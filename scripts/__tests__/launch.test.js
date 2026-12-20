const assert = require('node:assert/strict');
const test = require('node:test');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { rank, matchTier } = require('../../launch/rank.js');

const items = [
  { id: 'webcam', name: 'webcam', url: '/webcam', aliases: ['wc'] },
  { id: 'packcracker', name: 'pack cracker', url: '/packcracker' },
  { id: 'myscene', name: 'my scene', url: '/my-scene-web/' },
  { id: 'slime', name: 'slime volleyball 2000', url: '/slime/' },
  { id: 'squirrels', name: 'squirrel watch', url: '/squirrels/' },
  { id: 'store', name: 'store', url: '/store/', pinned: true },
  { id: 'old', name: 'old thing', url: '/old/', hidden: true },
  { id: 'tomebound', name: 'tomebound', url: 'https://tomebound.app/' },
];

test('no query: pinned first, then most recently opened, hidden left out', () => {
  const usage = { slime: { last: 100 }, webcam: { last: 300 }, squirrels: { last: 200 } };
  const ids = rank(items, usage, '').map(i => i.id);
  assert.deepEqual(ids.slice(0, 4), ['store', 'webcam', 'squirrels', 'slime']);
  assert.ok(!ids.includes('old'));
});

test('two letters put the name-prefix match on top', () => {
  assert.equal(rank(items, {}, 'we')[0].id, 'webcam');
  assert.equal(rank(items, {}, 'to')[0].id, 'tomebound');
});

test('aliases, word starts and initials match', () => {
  assert.equal(rank(items, {}, 'wc')[0].id, 'webcam');
  assert.equal(rank(items, {}, 'sc')[0].id, 'myscene');
  assert.equal(rank(items, {}, 'pc')[0].id, 'packcracker');
});

test('ties go to the most recently opened', () => {
  assert.equal(rank(items, {}, 's')[0].id, 'slime');
  assert.equal(rank(items, { squirrels: { last: 5 } }, 's')[0].id, 'squirrels');
});

test('non-matches are dropped', () => {
  assert.equal(matchTier(items[0], 'zzz'), null);
  assert.deepEqual(rank(items, {}, 'zzz'), []);
});

async function loadWorker() {
  return import(pathToFileURL(path.join(__dirname, '../../workers/launcher/worker.js')).href);
}

function memoryKv(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    async get(key, type) {
      if (!data.has(key)) return null;
      return type === 'json' ? JSON.parse(data.get(key)) : data.get(key);
    },
    async put(key, value) { data.set(key, value); },
  };
}

async function signer() {
  const { publicKey, privateKey } = await crypto.subtle.generateKey(
    { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' },
    true,
    ['sign', 'verify']
  );
  const jwk = { ...(await crypto.subtle.exportKey('jwk', publicKey)), kid: 'k1' };
  const b64 = obj => Buffer.from(JSON.stringify(obj)).toString('base64url');
  async function sign(claims) {
    const head = b64({ alg: 'RS256', kid: 'k1', typ: 'JWT' });
    const body = b64({ iss: 'https://clerk.test', exp: Math.floor(Date.now() / 1000) + 60, azp: 'https://bensonperry.com', ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(head + '.' + body));
    return head + '.' + body + '.' + Buffer.from(sig).toString('base64url');
  }
  const fetchJwks = async () => ({ ok: true, json: async () => ({ keys: [jwk] }) });
  return { sign, fetchJwks };
}

function req(method, p, tokenValue, body) {
  return new Request('https://launch-api.test' + p, {
    method,
    headers: { Authorization: 'Bearer ' + tokenValue, Origin: 'https://bensonperry.com', 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
}

test('worker: claim once, then only the owner can read and write', async () => {
  const { handle } = await loadWorker();
  const { sign, fetchJwks } = await signer();
  const env = { CLERK_ISSUER: 'https://clerk.test', CLAIM_CODE: 'secret', LAUNCH: memoryKv({ items: JSON.stringify(items) }) };
  const deps = { fetch: fetchJwks };
  const me = await sign({ sub: 'user_me' });
  const other = await sign({ sub: 'user_other' });

  let res = await handle(req('GET', '/state', me), env, {}, deps);
  assert.equal(res.status, 403);
  assert.equal((await res.json()).error, 'unclaimed');

  res = await handle(req('POST', '/claim', other, { code: 'wrong' }), env, {}, deps);
  assert.equal(res.status, 403);

  res = await handle(req('POST', '/claim', me, { code: 'secret' }), env, {}, deps);
  assert.equal(res.status, 200);

  res = await handle(req('POST', '/claim', other, { code: 'secret' }), env, {}, deps);
  assert.equal(res.status, 409);

  res = await handle(req('GET', '/state', other), env, {}, deps);
  assert.equal(res.status, 403);

  res = await handle(req('GET', '/state', me), env, {}, deps);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).items.length, items.length);

  res = await handle(req('POST', '/open', me, { id: 'webcam' }), env, {}, deps);
  assert.equal((await res.json()).usage.count, 1);

  res = await handle(req('PUT', '/items', me, { items: [{ id: 'a', name: 'a', url: 'javascript:alert(1)' }] }), env, {}, deps);
  assert.equal(res.status, 400);

  res = await handle(req('PUT', '/items', me, { items: [{ id: 'a', name: 'a', url: '/a', pinned: true }] }), env, {}, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(env.LAUNCH.data.get('items')), [{ id: 'a', name: 'a', url: '/a', aliases: [], pinned: true }]);
});

test('worker: rejects bad or foreign tokens', async () => {
  const { handle } = await loadWorker();
  const { sign, fetchJwks } = await signer();
  const env = { CLERK_ISSUER: 'https://clerk.test', LAUNCH: memoryKv({ owner: 'user_me' }) };
  const deps = { fetch: fetchJwks };

  let res = await handle(req('GET', '/state', 'not-a-token'), env, {}, deps);
  assert.equal(res.status, 401);

  res = await handle(req('GET', '/state', await sign({ sub: 'user_me', iss: 'https://evil.test' })), env, {}, deps);
  assert.equal(res.status, 401);

  res = await handle(req('GET', '/state', await sign({ sub: 'user_me', azp: 'https://evil.test' })), env, {}, deps);
  assert.equal(res.status, 401);

  res = await handle(req('GET', '/state', await sign({ sub: 'user_me', exp: 1 })), env, {}, deps);
  assert.equal(res.status, 401);
});
