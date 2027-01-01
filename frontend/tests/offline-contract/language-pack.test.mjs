/**
 * Node >=22.13 (avec --experimental-transform-types), no npm dependencies, no network. Exercises the real TS
 * consumer with in-memory browser API doubles. Not a browser/device test.
 */
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';

const source = await readFile(new URL('../../src/trainingAudioPack.ts', import.meta.url), 'utf8');
assert.equal(source.split('import.meta.env.VITE_TRAINING_AUDIO_PACKS').length, 2);
const scratch = await mkdtemp(join(tmpdir(), 'cr-audio-test-'));
let api;
try {
  const modulePath = join(scratch, 'consumer.mts');
  await writeFile(modulePath, source.replace('import.meta.env.VITE_TRAINING_AUDIO_PACKS', '"1"'));
  api = await import(pathToFileURL(modulePath).href);
} finally {
  await rm(scratch, { recursive: true, force: true });
}
const sha = data => createHash('sha256').update(data).digest('hex');
const locales = { sus: 'sus-Latn', ff: 'fuf-Latn', man: 'emk-Latn', kss: 'kqs-Latn', gkp: 'gkp-Latn', lom: 'tod-Latn' };
const text = 'Fixture only – priorité ?';
const options = ['Oui', 'Non'];
const raw = Buffer.from('synthetic bytes, not speech');
const hash = sha(raw);
const clip = role => ({ role, path: hash + '.wav', sha256: hash, bytes: raw.length, mime: 'audio/wav' });
const manifest = locale => ({
  schema_version: 1, scope: 'training_only', pack_id: 'fixture', version: 1, locale,
  synthetic: true, total_bytes: raw.length, items: [{ text_sha256: sha(JSON.stringify([text, ...options])), clips: ['question','A','B'].map(clip) }]
});

function environment() {
  const storage = new Map();
  const store = new Map();
  const local = new Proxy({
    getItem: k => storage.get(k) ?? null,
    setItem: (k,v) => storage.set(k,v),
    removeItem: k => storage.delete(k),
  }, {
    ownKeys: () => [...storage.keys()],
    getOwnPropertyDescriptor: () => ({ configurable: true, enumerable: true }),
  });
  globalThis.caches = {
    keys: async () => [...store.keys()],
    has: async k => store.has(k),
    delete: async k => store.delete(k),
    open: async k => {
      if (!store.has(k)) store.set(k, new Map());
      const values = store.get(k);
      return {
        match: async path => values.get(path)?.clone(),
        put: async (path, res) => values.set(path, res.clone()),
      };
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: local, configurable: true });
  Object.defineProperty(globalThis, 'navigator', { value: { storage: { estimate: async () => ({quota: 1e9, usage: 0}) } }, configurable: true });
  const requests = [];
  const served = new Map();
  let offline = false;
  globalThis.fetch = async (path, init) => {
    requests.push(path);
    assert.equal(init.credentials, 'omit');
    assert.equal(init.redirect, 'error');
    if (offline) throw new Error('offline');
    return served.get(path)?.clone() ?? new Response('', { status: 404 });
  };
  function publish(locale, actual = locale) {
    const base = '/training-audio/' + locale + '/';
    served.set(base + 'pack.json', new Response(JSON.stringify(manifest(actual)), { headers: {'content-type':'application/json'} }));
    served.set(base + hash + '.wav', new Response(raw));
  }
  return { requests, publish, goOffline: () => { offline = true; } };
}

for (const [ui, exact] of Object.entries(locales)) {
  test('exact locale ' + exact + ': offline playback + absence of network fallback', async () => {
    const env = environment();
    env.publish(exact);
    const installed = await api.installPack(ui);
    assert.equal(installed.synthetic, true);
    assert.equal(installed.questions, 1);
    assert.equal(env.requests[0], '/training-audio/' + exact + '/pack.json');
    const count = env.requests.length;
    env.goOffline();
    const clips = await api.clipsFor(ui, text, options);
    assert.equal(clips.length, 3);
    assert.deepEqual(Buffer.from(await clips[1].arrayBuffer()), raw);
    assert.equal(await api.clipsFor(ui, text, ['autre', 'Non']), null);
    assert.equal(env.requests.length, count);
    for (const other of Object.keys(locales).filter(x => x !== ui)) {
      assert.equal(await api.installedPack(other), null);
      assert.equal(await api.clipsFor(other, text, options), null);
    }
    await api.purgePacks();
    assert.deepEqual(await caches.keys(), []);
    assert.equal(await api.installedPack(ui), null);
  });
}

test('mismatched language manifest is rejected', async () => {
  const env = environment();
  env.publish(locales.sus, locales.ff);
  await assert.rejects(api.installPack('sus'), { code: 'invalid_pack' });
  assert.deepEqual(await caches.keys(), []);
});

test('French has no national pack fallback', async () => {
  const env = environment();
  await assert.rejects(api.installPack('fr'), { code: 'not_available' });
  assert.deepEqual(env.requests, []);
});
