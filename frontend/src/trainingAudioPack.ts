/**
 * Packs audio d'entraînement hors ligne (L07). Entraînement uniquement, jamais l'examen.
 *
 * Désactivé sauf si VITE_TRAINING_AUDIO_PACKS vaut "1" à la construction. Chaque fichier est
 * vérifié avant d'entrer en cache, puis de nouveau avant lecture. Un nouveau pack ne remplace
 * l'ancien qu'une fois complet. Aucun repli vers une autre langue : sans audio exact, on le dit.
 *
 * Format : docs/audit/language-ai-v1/OFFLINE-PACK-FORMAT.md.
 */
import type { Locale } from './i18n';

export const TRAINING_PACKS_ENABLED = import.meta.env.VITE_TRAINING_AUDIO_PACKS === '1';

const EXACT_LOCALE: Partial<Record<Locale, string>> = {
  ff: 'fuf-Latn', man: 'emk-Latn', sus: 'sus-Latn', kss: 'kqs-Latn', gkp: 'gkp-Latn', lom: 'tod-Latn',
};
const PREFIX = 'cr-training-audio:';
const MAX_BYTES = 60 * 1024 * 1024;
const MAX_MANIFEST_BYTES = 2 * 1024 * 1024;
const ROLES = ['question', 'A', 'B', 'C', 'D', 'E', 'F'];
const MIMES = new Set(['audio/wav', 'audio/mpeg', 'audio/mp4', 'audio/ogg']);
const HASH = /^[0-9a-f]{64}$/;

export type PackErrorCode =
  | 'not_available' | 'offline' | 'invalid_pack' | 'corrupt_file' | 'storage_full' | 'older_version' | 'unsupported';

export class PackError extends Error {
  constructor(readonly code: PackErrorCode) { super(code); }
}

interface Clip { role: string; path: string; sha256: string; bytes: number; mime: string }
interface Pack {
  schema_version: 1; scope: 'training_only'; pack_id: string; version: number; locale: string;
  synthetic: boolean; total_bytes: number; items: { text_sha256: string; clips: Clip[] }[];
}
export interface InstalledPack { version: number; synthetic: boolean; questions: number; bytes: number }

async function sha256(data: BufferSource): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(hash, b => b.toString(16).padStart(2, '0')).join('');
}

/** Même calcul que scripts/training_audio_pack.py (text_key). */
export function textKey(text: string, options: string[]): Promise<string> {
  return sha256(new TextEncoder().encode(JSON.stringify([text, ...options])));
}

function hasExactly(value: unknown, keys: string[]): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    && Object.keys(value).sort().join() === [...keys].sort().join();
}

/** Refuse tout champ inconnu : une clé de correction ne peut pas être acceptée par mégarde. */
function parsePack(raw: string, locale: string): Pack {
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new PackError('invalid_pack'); }
  const fail = () => { throw new PackError('invalid_pack'); };
  if (!hasExactly(value, ['schema_version', 'scope', 'pack_id', 'version', 'locale', 'synthetic', 'total_bytes', 'items'])
    || value.schema_version !== 1 || value.scope !== 'training_only' || value.locale !== locale
    || typeof value.pack_id !== 'string' || typeof value.synthetic !== 'boolean'
    || !Number.isInteger(value.version) || (value.version as number) < 1
    || !Array.isArray(value.items) || !value.items.length || value.items.length > 500) return fail();
  const sizes = new Map<string, number>();
  const seen = new Set<string>();
  for (const item of value.items as unknown[]) {
    if (!hasExactly(item, ['text_sha256', 'clips']) || typeof item.text_sha256 !== 'string'
      || !HASH.test(item.text_sha256) || seen.has(item.text_sha256)
      || !Array.isArray(item.clips) || item.clips.length < 3 || item.clips.length > ROLES.length) return fail();
    seen.add(item.text_sha256);
    for (const [index, clip] of (item.clips as unknown[]).entries()) {
      if (!hasExactly(clip, ['role', 'path', 'sha256', 'bytes', 'mime']) || clip.role !== ROLES[index]
        || typeof clip.sha256 !== 'string' || !HASH.test(clip.sha256)
        || typeof clip.path !== 'string' || !new RegExp(`^${clip.sha256}\\.[a-z0-9]{3,4}$`).test(clip.path)
        || typeof clip.mime !== 'string' || !MIMES.has(clip.mime)
        || !Number.isInteger(clip.bytes) || (clip.bytes as number) < 1) return fail();
      sizes.set(clip.path, clip.bytes as number);
    }
  }
  if ([...sizes.values()].reduce((a, b) => a + b, 0) > MAX_BYTES) return fail();
  return value as unknown as Pack;
}

const pointerKey = (locale: string) => `${PREFIX}${locale}`;

function activeCache(locale: string): string | null {
  try { return localStorage.getItem(pointerKey(locale)); } catch { return null; }
}

function exact(locale: Locale): string {
  const value = EXACT_LOCALE[locale];
  if (!value) throw new PackError('not_available');
  if (typeof caches === 'undefined' || !crypto?.subtle) throw new PackError('unsupported');
  return value;
}

async function readInstalled(locale: string): Promise<{ cache: Cache; pack: Pack } | null> {
  const name = activeCache(locale);
  if (!name || !(await caches.has(name))) return null;
  const cache = await caches.open(name);
  const stored = await cache.match('/pack.json');
  if (!stored) return null;
  try { return { cache, pack: parsePack(await stored.text(), locale) }; } catch { return null; }
}

function summary(pack: Pack): InstalledPack {
  return { version: pack.version, synthetic: pack.synthetic, questions: pack.items.length, bytes: pack.total_bytes };
}

export async function installedPack(locale: Locale): Promise<InstalledPack | null> {
  const found = await readInstalled(exact(locale));
  return found ? summary(found.pack) : null;
}

async function download(path: string): Promise<Response> {
  let response: Response;
  try {
    // Même origine, sans cookie ni jeton, sans redirection vers un autre serveur.
    response = await fetch(path, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  } catch { throw new PackError('offline'); }
  if (!response.ok) throw new PackError('not_available');
  return response;
}

async function bytesOf(response: Response): Promise<ArrayBuffer> {
  try { return await response.arrayBuffer(); } catch { throw new PackError('offline'); }
}

/** Télécharge, vérifie, puis active. Une coupure garde les fichiers déjà vérifiés pour la reprise. */
export async function installPack(
  locale: Locale, onProgress: (done: number, total: number) => void = () => {}, signal?: AbortSignal,
): Promise<InstalledPack> {
  const target = exact(locale);
  const base = `/training-audio/${target}/`;
  const response = await download(`${base}pack.json`);
  // Un hébergement d'application monopage répond index.html pour un fichier absent.
  if (!response.headers.get('content-type')?.includes('json')) throw new PackError('not_available');
  const manifest = await bytesOf(response);
  if (manifest.byteLength > MAX_MANIFEST_BYTES) throw new PackError('invalid_pack');
  const raw = new TextDecoder().decode(manifest);
  const pack = parsePack(raw, target);
  const current = await readInstalled(target);
  if (current && pack.version < current.pack.version) throw new PackError('older_version');

  const name = `${PREFIX}${target}:${await sha256(manifest)}`;
  const files = new Map(pack.items.flatMap(item => item.clips).map(clip => [clip.path, clip]));
  try {
    const estimate = await navigator.storage?.estimate?.();
    if (estimate?.quota && estimate.quota - (estimate.usage ?? 0) < pack.total_bytes * 1.1) {
      throw new PackError('storage_full');
    }
    const cache = await caches.open(name);
    let done = 0;
    for (const clip of files.values()) {
      if (signal?.aborted) throw new PackError('offline');
      const kept = await cache.match(`/${clip.path}`);
      if (!kept || (await sha256(await kept.arrayBuffer())) !== clip.sha256) {
        const data = await bytesOf(await download(base + clip.path));
        if (data.byteLength !== clip.bytes || (await sha256(data)) !== clip.sha256) throw new PackError('corrupt_file');
        await cache.put(`/${clip.path}`, new Response(data, { headers: { 'content-type': clip.mime } }));
      }
      onProgress(++done, files.size);
    }
    await cache.put('/pack.json', new Response(raw, { headers: { 'content-type': 'application/json' } }));
    // Déconnexion pendant le téléchargement : ne pas réactiver un pack purgé.
    if (signal?.aborted) { await caches.delete(name); throw new PackError('offline'); }
    localStorage.setItem(pointerKey(target), name);
  } catch (error) {
    if (error instanceof PackError) throw error;
    throw new PackError('storage_full');
  }
  // L'ancien pack n'est retiré qu'après l'activation du nouveau.
  for (const old of await caches.keys()) {
    if (old.startsWith(`${PREFIX}${target}:`) && old !== name) await caches.delete(old);
  }
  return summary(pack);
}

/** Clips de la question affichée, dans l'ordre question, A, B… ; null si le pack ne la contient pas. */
export async function clipsFor(locale: Locale, text: string, options: string[]): Promise<Blob[] | null> {
  const target = exact(locale);
  const found = await readInstalled(target);
  if (!found) return null;
  const key = await textKey(text, options);
  const item = found.pack.items.find(entry => entry.text_sha256 === key);
  if (!item || item.clips.length !== options.length + 1) return null;
  const blobs: Blob[] = [];
  for (const clip of item.clips) {
    const data = await (await found.cache.match(`/${clip.path}`))?.arrayBuffer();
    if (!data || (await sha256(data)) !== clip.sha256) throw new PackError('corrupt_file');
    blobs.push(new Blob([data], { type: clip.mime }));
  }
  return blobs;
}

const purgeListeners = new Set<() => void>();
export function onPurge(listener: () => void): () => void {
  purgeListeners.add(listener);
  return () => { purgeListeners.delete(listener); };
}

/** Retire les packs de cet appareil : tous à la déconnexion, ou ceux d'une seule langue. */
export async function purgePacks(locale?: Locale): Promise<void> {
  purgeListeners.forEach(listener => listener());
  const prefix = locale ? pointerKey(exact(locale)) : PREFIX;
  try {
    Object.keys(localStorage).filter(k => k.startsWith(prefix)).forEach(k => localStorage.removeItem(k));
    if (typeof caches === 'undefined') return;
    await Promise.all((await caches.keys()).filter(k => k.startsWith(prefix)).map(k => caches.delete(k)));
  } catch { /* stockage refusé par le navigateur : rien n'a pu y être écrit */ }
}
