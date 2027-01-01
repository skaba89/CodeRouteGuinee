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
const MIMES = new Map([['wav', 'audio/wav'], ['mp3', 'audio/mpeg'], ['m4a', 'audio/mp4'], ['ogg', 'audio/ogg'], ['opus', 'audio/ogg']]);
const SIGNING_KEYS = import.meta.env?.VITE_TRAINING_AUDIO_SIGNING_KEYS ?? '';
const MIN_SIGNED_VERSION = import.meta.env?.VITE_TRAINING_AUDIO_MIN_SIGNED_VERSION ?? '1';
const FLOOR_PREFIX = 'cr-training-version-floor:';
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
    || typeof value.pack_id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,40}$/.test(value.pack_id) || typeof value.synthetic !== 'boolean'
    || !Number.isSafeInteger(value.version) || (value.version as number) < 1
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
        || typeof clip.mime !== 'string' || MIMES.get(clip.path.split('.').at(-1) ?? '') !== clip.mime
        || !Number.isSafeInteger(clip.bytes) || (clip.bytes as number) < 1) return fail();
      if (sizes.has(clip.path) && sizes.get(clip.path) !== clip.bytes) return fail();
      sizes.set(clip.path, clip.bytes as number);
    }
  }
  const total = [...sizes.values()].reduce((a, b) => a + b, 0);
  if (total > MAX_BYTES || value.total_bytes !== total) return fail();
  return value as unknown as Pack;
}

/** The keys are public trust anchors pinned at build time, never fetched with the pack.
 * One active and one transition key are supported. Remove a revoked key in the next build.
 */
async function verifySignature(manifest: ArrayBuffer, signature: ArrayBuffer): Promise<void> {
  const keys = SIGNING_KEYS.split(',').map(key => key.trim());
  if (keys.length > 2 || keys.some(key => !HASH.test(key))
    || new Set(keys).size !== keys.length || signature.byteLength !== 64) throw new PackError('invalid_pack');
  try {
    for (const hex of keys) {
      const raw = new Uint8Array(32);
      for (let i = 0; i < raw.length; i++) raw[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
      const key = await crypto.subtle.importKey('raw', raw, 'Ed25519', false, ['verify']);
      if (await crypto.subtle.verify('Ed25519', key, signature, manifest)) return;
    }
  } catch { throw new PackError('unsupported'); }
  throw new PackError('invalid_pack');
}

function requireFloor(locale: string, version: number, digest: string): void {
  const min = Number(MIN_SIGNED_VERSION);
  if (!/^[1-9][0-9]*$/.test(MIN_SIGNED_VERSION) || !Number.isSafeInteger(min)) throw new PackError('invalid_pack');
  if (version < min) throw new PackError('older_version');
  const value = localStorage.getItem(FLOOR_PREFIX + locale);
  if (value === null) return;
  let floor: unknown;
  try { floor = JSON.parse(value); } catch { throw new PackError('invalid_pack'); }
  if (!hasExactly(floor, ['version', 'digest']) || !Number.isSafeInteger(floor.version)
    || (floor.version as number) < 1 || typeof floor.digest !== 'string' || !HASH.test(floor.digest))
    throw new PackError('invalid_pack');
  if (version < (floor.version as number) || (version === floor.version && digest !== floor.digest))
    throw new PackError('older_version');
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
  try {
    const manifest = await stored.arrayBuffer();
    if (manifest.byteLength > MAX_MANIFEST_BYTES) return null;
    const pack = parsePack(new TextDecoder('utf-8', { fatal: true }).decode(manifest), locale);
    if (SIGNING_KEYS || !pack.synthetic) {
      const sig = await cache.match('/pack.sig');
      if (!sig) return null;
      await verifySignature(manifest, await sig.arrayBuffer());
      requireFloor(locale, pack.version, await sha256(manifest));
    }
    return { cache, pack };
  } catch { return null; }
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
  let raw: string;
  try { raw = new TextDecoder('utf-8', { fatal: true }).decode(manifest); }
  catch { throw new PackError('invalid_pack'); }
  const pack = parsePack(raw, target);
  const digest = await sha256(manifest);
  let signature: ArrayBuffer | undefined;
  if (SIGNING_KEYS || !pack.synthetic) {
    // No trusted key means no real pack, even if its per-clip hashes match.
    if (!SIGNING_KEYS) throw new PackError('invalid_pack');
    signature = await bytesOf(await download(`${base}pack.sig`));
    await verifySignature(manifest, signature);
    requireFloor(target, pack.version, digest);
  }
  const current = await readInstalled(target);
  if (current && pack.version < current.pack.version) throw new PackError('older_version');

  const name = `${PREFIX}${target}:${digest}`;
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
    await cache.put('/pack.json', new Response(manifest, { headers: { 'content-type': 'application/json' } }));
    if (signature) await cache.put('/pack.sig', new Response(signature, { headers: { 'content-type': 'application/octet-stream' } }));
    // Déconnexion pendant le téléchargement : ne pas réactiver un pack purgé.
    if (signal?.aborted) { await caches.delete(name); throw new PackError('offline'); }
    if (signature) {
      // Recheck after awaits. The floor persists across logout, without user data.
      requireFloor(target, pack.version, digest);
      localStorage.setItem(FLOOR_PREFIX + target, JSON.stringify({ version: pack.version, digest }));
    }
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
    if (!data || data.byteLength !== clip.bytes || (await sha256(data)) !== clip.sha256) throw new PackError('corrupt_file');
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
