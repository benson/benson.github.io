// Launcher API for bensonperry.com/launch/.
//
// The static page on GitHub Pages holds no project links. Cloudflare Access
// guards bensonperry.com/launch/* (page and API) and only lets Benson in. This
// Worker runs on bensonperry.com/launch/api/* and checks the Access JWT that
// Access adds to every request it lets through, so a request that skipped
// Access is refused. The list of links and the open history live in KV.
//
// Routes (all JSON, under /launch/api):
//   GET  /state           -> { items, usage }
//   POST /open  {id}      -> records that an item was opened
//   PUT  /items {items}   -> replaces the list (edit mode)

const API_PREFIX = '/launch/api';
const MAX_ITEMS = 300;
const CERTS_TTL_MS = 60 * 60 * 1000;

let certsCache = { at: 0, keys: [] };

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
}

function b64urlToBytes(input) {
  const b64 = String(input).replace(/-/g, '+').replace(/_/g, '/');
  const padded = b64 + '='.repeat((4 - (b64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function b64urlToJson(input) {
  return JSON.parse(new TextDecoder().decode(b64urlToBytes(input)));
}

function teamOrigin(env) {
  return 'https://' + String(env.ACCESS_TEAM_DOMAIN || '').replace(/^https?:\/\//, '').replace(/\/$/, '');
}

async function getCerts(env, fetchImpl, force = false) {
  if (!force && certsCache.keys.length && Date.now() - certsCache.at < CERTS_TTL_MS) return certsCache.keys;
  const res = await fetchImpl(teamOrigin(env) + '/cdn-cgi/access/certs');
  if (!res.ok) throw new Error('could not load Access signing keys');
  const body = await res.json();
  certsCache = { at: Date.now(), keys: body.keys || [] };
  return certsCache.keys;
}

function accessToken(request) {
  const header = request.headers.get('Cf-Access-Jwt-Assertion');
  if (header) return header;
  const cookie = request.headers.get('Cookie') || '';
  const match = cookie.match(/(?:^|;\s*)CF_Authorization=([^;]+)/);
  return match ? match[1] : '';
}

async function verifyAccessJwt(token, env, fetchImpl = fetch) {
  if (!env.ACCESS_TEAM_DOMAIN || !env.ACCESS_AUD) throw new Error('access is not configured');
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('missing or invalid Access token');
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('unsupported token algorithm');

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now - 5) throw new Error('token expired');
  if (payload.nbf && payload.nbf > now + 5) throw new Error('token not active');
  if (String(payload.iss || '') !== teamOrigin(env)) throw new Error('token issuer is not allowed');
  const aud = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (!aud.includes(env.ACCESS_AUD)) throw new Error('token audience is not allowed');

  let keys = await getCerts(env, fetchImpl);
  let jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) {
    keys = await getCerts(env, fetchImpl, true);
    jwk = keys.find(k => k.kid === header.kid);
  }
  if (!jwk) throw new Error('unknown signing key');

  const key = await crypto.subtle.importKey(
    'jwk',
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: 'RS256', ext: true },
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), signed);
  if (!ok) throw new Error('invalid token signature');
  return { email: String(payload.email || ''), sub: String(payload.sub || '') };
}

async function readJson(env, key, fallback) {
  const value = await env.LAUNCH.get(key, 'json');
  return value == null ? fallback : value;
}

function cleanItems(input) {
  if (!Array.isArray(input)) throw new Error('items must be a list');
  if (input.length > MAX_ITEMS) throw new Error('too many items');
  const seen = new Set();
  return input.map(raw => {
    const id = String(raw.id || '').trim().slice(0, 80);
    const name = String(raw.name || '').trim().slice(0, 80);
    const url = String(raw.url || '').trim().slice(0, 500);
    if (!id || !name || !url) throw new Error('each item needs id, name and url');
    if (seen.has(id)) throw new Error('duplicate id: ' + id);
    seen.add(id);
    const parsed = new URL(url, 'https://bensonperry.com');
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') throw new Error('bad url: ' + url);
    const aliases = Array.isArray(raw.aliases)
      ? raw.aliases.map(a => String(a).trim().slice(0, 40)).filter(Boolean).slice(0, 10)
      : [];
    const item = { id, name, url, aliases };
    if (raw.desc) item.desc = String(raw.desc).trim().slice(0, 160);
    if (raw.pinned) item.pinned = true;
    if (raw.hidden) item.hidden = true;
    return item;
  });
}


// ---------- discovery ----------
//
// Finds every page served under bensonperry.com/<path> and adds the new ones
// to the list:
//   1. folders in benson/benson.github.io that have an index.html
//   2. benson's other repos with GitHub Pages (served at /<repo>/)
//   3. Worker routes on the bensonperry.com zone (needs CF_API_TOKEN with
//      Workers Routes read; skipped without it)
// A path is only ever added once (KV "discovered"), so deleting an item in
// edit mode keeps it gone.

const SITE = 'https://bensonperry.com';
const GITHUB_USER = 'benson';
const SITE_REPO = 'benson.github.io';
const DISCOVER_EVERY_MS = 60 * 60 * 1000;
const SKIP_PATHS = new Set(['launch', 'api', 'cdn-cgi', 'node_modules', 'scripts', 'shared', 'workers', '.github', 'easy-cache']);

function pathKey(url) {
  try {
    const u = new URL(url, SITE + '/');
    if (u.hostname !== 'bensonperry.com') return u.hostname + u.pathname.replace(/\/+$/, '');
    return u.pathname.replace(/^\/+|\/+$/g, '').toLowerCase();
  } catch {
    return String(url);
  }
}

// Keys under which an existing item counts as already known: its full path,
// its first path segment (/vellum-ui/design-system/ covers vellum-ui), and the
// subdomain of a *.bensonperry.com link (9albums.bensonperry.com covers 9albums).
function knownKeys(url) {
  const keys = [pathKey(url)];
  try {
    const u = new URL(url, SITE + '/');
    if (u.hostname === 'bensonperry.com') {
      const first = u.pathname.split('/').filter(Boolean)[0];
      if (first) keys.push(first.toLowerCase());
    } else if (u.hostname.endsWith('.bensonperry.com')) {
      keys.push(u.hostname.slice(0, -'.bensonperry.com'.length).toLowerCase());
    }
  } catch {}
  return keys;
}

function prettyName(slug) {
  return slug.replace(/[-_]+/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase().trim();
}

async function githubJson(path, env, fetchImpl) {
  const headers = { 'User-Agent': 'bensonperry-launcher', Accept: 'application/vnd.github+json' };
  if (env.GITHUB_TOKEN) headers.Authorization = 'Bearer ' + env.GITHUB_TOKEN;
  const res = await fetchImpl('https://api.github.com' + path, { headers });
  if (!res.ok) throw new Error('github ' + path + ' -> ' + res.status);
  return res.json();
}

async function siteRepoFolders(env, fetchImpl) {
  const tree = await githubJson(`/repos/${GITHUB_USER}/${SITE_REPO}/git/trees/HEAD?recursive=1`, env, fetchImpl);
  const out = [];
  for (const entry of tree.tree || []) {
    const m = /^([^/]+)\/index\.html$/.exec(entry.path);
    if (m && entry.type === 'blob') out.push({ slug: m[1], source: 'repo folder' });
  }
  return out;
}

async function pagesRepos(env, fetchImpl) {
  const out = [];
  for (let page = 1; page <= 5; page++) {
    const repos = await githubJson(`/users/${GITHUB_USER}/repos?per_page=100&type=owner&page=${page}`, env, fetchImpl);
    for (const r of repos) {
      if (r.has_pages && r.name.toLowerCase() !== SITE_REPO && !r.archived) {
        out.push({ slug: r.name, desc: r.description || '', source: 'github pages' });
      }
    }
    if (repos.length < 100) break;
  }
  return out;
}

async function workerRoutes(env, fetchImpl) {
  if (!env.CF_API_TOKEN || !env.CF_ZONE_ID) return [];
  const res = await fetchImpl(`https://api.cloudflare.com/client/v4/zones/${env.CF_ZONE_ID}/workers/routes`, {
    headers: { Authorization: 'Bearer ' + env.CF_API_TOKEN },
  });
  if (!res.ok) throw new Error('cloudflare routes -> ' + res.status);
  const body = await res.json();
  const out = [];
  for (const route of body.result || []) {
    const m = /^bensonperry\.com\/([A-Za-z0-9._-]+)/.exec(route.pattern || '');
    if (m) out.push({ slug: m[1], source: 'worker', noSlash: true });
  }
  return out;
}

async function discover(env, fetchImpl = fetch) {
  const results = await Promise.allSettled([
    siteRepoFolders(env, fetchImpl),
    pagesRepos(env, fetchImpl),
    workerRoutes(env, fetchImpl),
  ]);
  const errors = results.filter(r => r.status === 'rejected').map(r => String(r.reason?.message || r.reason));
  const found = results.filter(r => r.status === 'fulfilled').flatMap(r => r.value);

  const [items, discovered] = await Promise.all([readJson(env, 'items', []), readJson(env, 'discovered', null)]);
  // The first run treats everything already in the list as known.
  const known = new Set(discovered || []);
  for (const it of items) for (const k of knownKeys(it.url)) known.add(k);
  const ids = new Set(items.map(it => it.id));

  const added = [];
  for (const f of found) {
    const key = f.slug.toLowerCase();
    if (SKIP_PATHS.has(key) || f.slug.startsWith('.') || known.has(key)) continue;
    known.add(key);
    let id = key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'page';
    for (let n = 2; ids.has(id); n++) id = key + '-' + n;
    ids.add(id);
    const item = { id, name: prettyName(f.slug), url: '/' + f.slug + (f.noSlash ? '' : '/'), aliases: [] };
    if (f.desc) item.desc = String(f.desc).slice(0, 160);
    items.push(item);
    added.push(item);
  }

  const writes = [
    env.LAUNCH.put('discovered', JSON.stringify([...known])),
    env.LAUNCH.put('discoveredAt', String(Date.now())),
  ];
  if (added.length) writes.push(env.LAUNCH.put('items', JSON.stringify(items)));
  await Promise.all(writes);
  return { added, errors, found: found.length };
}

async function discoverIfStale(env, fetchImpl) {
  const last = Number((await env.LAUNCH.get('discoveredAt')) || 0);
  if (Date.now() - last < DISCOVER_EVERY_MS) return null;
  return discover(env, fetchImpl);
}

async function handle(request, env, ctx, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  const url = new URL(request.url);
  const path = url.pathname.startsWith(API_PREFIX) ? url.pathname.slice(API_PREFIX.length) || '/' : url.pathname;

  try {
    await verifyAccessJwt(accessToken(request), env, fetchImpl);
  } catch (err) {
    return json({ error: 'unauthorized', detail: err.message }, 401);
  }

  if (path === '/state' && request.method === 'GET') {
    // Looking for new pages can take a few seconds, so it runs after the
    // response; the next load shows anything it added.
    if (ctx && ctx.waitUntil) ctx.waitUntil(discoverIfStale(env, fetchImpl).catch(() => {}));
    const [items, usage] = await Promise.all([readJson(env, 'items', []), readJson(env, 'usage', {})]);
    return json({ items, usage });
  }

  if (path === '/open' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '');
    if (!id) return json({ error: 'missing id' }, 400);
    const usage = await readJson(env, 'usage', {});
    const prev = usage[id] || { count: 0 };
    usage[id] = { last: Date.now(), count: (prev.count || 0) + 1 };
    await env.LAUNCH.put('usage', JSON.stringify(usage));
    return json({ ok: true, usage: usage[id] });
  }

  if (path === '/items' && request.method === 'PUT') {
    const body = await request.json().catch(() => ({}));
    let items;
    try {
      items = cleanItems(body.items);
    } catch (err) {
      return json({ error: err.message }, 400);
    }
    await env.LAUNCH.put('items', JSON.stringify(items));
    return json({ ok: true, items });
  }

  if (path === '/discover' && request.method === 'POST') {
    const result = await discover(env, fetchImpl);
    const items = await readJson(env, 'items', []);
    return json({ ok: true, ...result, items });
  }

  return json({ error: 'not found' }, 404);
}

export default {
  fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
  scheduled(event, env, ctx) {
    ctx.waitUntil(discover(env));
  },
};

export { handle, verifyAccessJwt, cleanItems, discover, pathKey };
