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
    const body = b64({ iss: 'https://team.cloudflareaccess.com', aud: ['aud123'], exp: Math.floor(Date.now() / 1000) + 60, email: 'me@example.com', ...claims });
    const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', privateKey, Buffer.from(head + '.' + body));
    return head + '.' + body + '.' + Buffer.from(sig).toString('base64url');
  }
  const fetchCerts = async url => {
    assert.equal(url, 'https://team.cloudflareaccess.com/cdn-cgi/access/certs');
    return { ok: true, json: async () => ({ keys: [jwk] }) };
  };
  return { sign, fetchCerts };
}

function req(method, p, token, body, { cookie = false } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token && cookie) headers.Cookie = 'other=1; CF_Authorization=' + token;
  else if (token) headers['Cf-Access-Jwt-Assertion'] = token;
  return new Request('https://bensonperry.com/launch/api' + p, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

const baseEnv = () => ({
  ACCESS_TEAM_DOMAIN: 'team.cloudflareaccess.com',
  ACCESS_AUD: 'aud123',
  LAUNCH: memoryKv({ items: JSON.stringify(items) }),
});

test('worker: a valid Access token can read, record opens and save the list', async () => {
  const { handle } = await loadWorker();
  const { sign, fetchCerts } = await signer();
  const env = baseEnv();
  const deps = { fetch: fetchCerts };
  const token = await sign({});

  let res = await handle(req('GET', '/state', token), env, {}, deps);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).items.length, items.length);

  res = await handle(req('GET', '/state', token, null, { cookie: true }), env, {}, deps);
  assert.equal(res.status, 200);

  res = await handle(req('POST', '/open', token, { id: 'webcam' }), env, {}, deps);
  assert.equal((await res.json()).usage.count, 1);

  res = await handle(req('PUT', '/items', token, { items: [{ id: 'a', name: 'a', url: 'javascript:alert(1)' }] }), env, {}, deps);
  assert.equal(res.status, 400);

  res = await handle(req('PUT', '/items', token, { items: [{ id: 'a', name: 'a', url: '/a', pinned: true }] }), env, {}, deps);
  assert.equal(res.status, 200);
  assert.deepEqual(JSON.parse(env.LAUNCH.data.get('items')), [{ id: 'a', name: 'a', url: '/a', aliases: [], pinned: true }]);
});

test('worker: refuses requests that did not come through the right Access app', async () => {
  const { handle } = await loadWorker();
  const { sign, fetchCerts } = await signer();
  const env = baseEnv();
  const deps = { fetch: fetchCerts };

  for (const token of [
    '',
    'not-a-token',
    await sign({ aud: ['other-app'] }),
    await sign({ iss: 'https://evil.cloudflareaccess.com' }),
    await sign({ exp: 1 }),
  ]) {
    const res = await handle(req('GET', '/state', token), env, {}, deps);
    assert.equal(res.status, 401);
  }

  const tampered = (await sign({})).replace(/\.([^.]+)\./, (m, body) => '.' + Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, 'base64url')), email: 'x@y.z' })).toString('base64url') + '.');
  const res = await handle(req('GET', '/state', tampered), env, {}, deps);
  assert.equal(res.status, 401);
});
