/** Node >=22.13 --experimental-transform-types. Real Ed25519, simulated storage/network. */
import assert from 'node:assert/strict';
import { readFile, mkdtemp, writeFile, rm } from 'node:fs/promises';
import { createHash, generateKeyPairSync, sign as cryptoSign } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';

const source = await readFile(new URL('../../src/trainingAudioPack.ts', import.meta.url), 'utf8');
const signer = generateKeyPairSync('ed25519');
const second = generateKeyPairSync('ed25519');
const foreign = generateKeyPairSync('ed25519');
const keyHex = key => key.publicKey.export({format:'der', type:'spki'}).subarray(-32).toString('hex');
async function load(keys = keyHex(signer), min = '1') {
  const dir = await mkdtemp(join(tmpdir(), 'cr-signed-test-'));
  try {
    const path = join(dir, 'consumer.mts');
    await writeFile(path, source.replaceAll('import.meta.env', '(' + JSON.stringify({
      VITE_TRAINING_AUDIO_PACKS: '1',
      VITE_TRAINING_AUDIO_SIGNING_KEYS: keys,
      VITE_TRAINING_AUDIO_MIN_SIGNED_VERSION: min,
    }) + ')'));
    return await import(pathToFileURL(path).href);
  } finally { await rm(dir, {recursive:true, force:true}); }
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
  synthetic: false, total_bytes: raw.length, items: [{ text_sha256: sha(JSON.stringify([text, ...options])), clips: ['question','A','B'].map(clip) }]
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
  function publish({ version = 1, key = signer, mutate, signature = true, alter = false, signWithOpenSSL = false } = {}) {
    const base = '/training-audio/sus-Latn/';
    const pack = { ...manifest('sus-Latn'), version };
    mutate?.(pack);
    const body = Buffer.from(JSON.stringify(pack));
    const sig = signWithOpenSSL ? opensslSign(body, key) : cryptoSign(null, body, key.privateKey);
    served.set(base + 'pack.json', new Response(alter ? Buffer.concat([body, Buffer.from(' ')]) : body, { headers: {'content-type':'application/json'} }));
    if (signature) served.set(base + 'pack.sig', new Response(sig)); else served.delete(base + 'pack.sig');
    served.set(base + hash + '.wav', new Response(raw));
  }
  return { requests, publish, goOffline: () => { offline = true; } };
}


test('real signed pack downloads, re-verifies cached bytes then plays offline', async () => {
  const api = await load();
  const env = environment(); env.publish();
  assert.equal((await api.installPack('sus')).synthetic, false);
  const count = env.requests.length; env.goOffline();
  assert.equal((await api.clipsFor('sus', text, options)).length, 3);
  assert.equal(env.requests.length, count);
});
test('real pack refused without pinned key', async () => {
  const api = await load(''); const env = environment(); env.publish();
  await assert.rejects(api.installPack('sus'), {code:'invalid_pack'});
  assert.deepEqual(await caches.keys(), []);
});
for (const [name, config] of Object.entries({
  'foreign key': {key:foreign}, 'altered manifest bytes': {alter:true},
  'missing signature': {signature:false}, 'wrong total': {mutate:p=>p.total_bytes++},
  'alien locale': {mutate:p=>p.locale='fuf-Latn'},
})) test(name + ' refused before cache activation', async () => {
  const api = await load(); const env = environment(); env.publish(config);
  await assert.rejects(api.installPack('sus'));
  assert.deepEqual(await caches.keys(), []);
});
test('cache manifest tampering and signature tampering each invalidate playback', async () => {
  const api = await load(); const env = environment(); env.publish(); await api.installPack('sus');
  const cache = await caches.open((await caches.keys())[0]);
  const signed = await cache.match('/pack.sig');
  const manifestRes = await cache.match('/pack.json');
  await cache.put('/pack.sig', new Response(Buffer.alloc(64)));
  assert.equal(await api.clipsFor('sus',text,options), null);
  await cache.put('/pack.sig', signed);
  const body = (await manifestRes.text()) + ' ';
  await cache.put('/pack.json',new Response(body));
  assert.equal(await api.clipsFor('sus',text,options), null);
});
test('rotation accepts second pinned key, new build removes old key', async () => {
  const both = await load(keyHex(signer)+','+keyHex(second));
  const env = environment(); env.publish({key:second}); await both.installPack('sus');
  const oldOnly = await load(keyHex(signer));
  assert.equal(await oldOnly.installedPack('sus'), null);
  const newOnly = await load(keyHex(second));
  assert.equal((await newOnly.installedPack('sus')).version, 1);
});
test('build floor and logout-persistent floor reject rollback; same-version mutation rejected', async () => {
  const api = await load(keyHex(signer),'2');
  const env = environment(); env.publish({version:1});
  await assert.rejects(api.installPack('sus'),{code:'older_version'});
  env.publish({version:3}); await api.installPack('sus');
  await api.purgePacks(); assert.deepEqual(await caches.keys(),[]);
  env.publish({version:2}); await assert.rejects(api.installPack('sus'),{code:'older_version'});
  env.publish({version:3,mutate:p=>p.pack_id='different'});
  await assert.rejects(api.installPack('sus'),{code:'older_version'});
  env.publish({version:4}); assert.equal((await api.installPack('sus')).version,4);
});
test('malformed key and malformed minimum do not enable pack', async () => {
  let api = await load('garbage'); let env=environment(); env.publish();
  await assert.rejects(api.installPack('sus'),{code:'invalid_pack'});
  api = await load(keyHex(signer),'0'); env=environment(); env.publish();
  await assert.rejects(api.installPack('sus'),{code:'invalid_pack'});
});

function opensslSign(body, key) {
  const dir = mkdtempSync(join(tmpdir(), 'cr-openssl-fixture-'));
  try {
    const priv = join(dir,'fixture.pem'), input = join(dir,'pack.json'), sig=join(dir,'pack.sig');
    writeFileSync(priv, key.privateKey.export({ type:'pkcs8', format:'pem' }),{mode:0o600});
    writeFileSync(input,body);
    execFileSync('openssl',['pkeyutl','-sign','-rawin','-inkey',priv,'-in',input,'-out',sig],{stdio:'pipe'});
    return readFileSync(sig);
  } finally { rmSync(dir,{recursive:true,force:true}); }
}
test('OpenSSL P07 wire-format signature interoperates with real WebCrypto', {
  skip: spawnSync('openssl',['version'],{stdio:'ignore'}).status !== 0
}, async () => {
  const api=await load(); const env=environment();
  env.publish({signWithOpenSSL:true});
  assert.equal((await api.installPack('sus')).version,1);
  env.goOffline();
  assert.equal((await api.clipsFor('sus',text,options)).length,3);
});
