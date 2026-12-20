// Launcher API for bensonperry.com/launch/.
//
// The static page on GitHub Pages holds no project links. It signs in with
// Clerk and calls this Worker, which only answers the owner's Clerk account.
// The list of links and the open history live in KV.
//
// Routes (all JSON):
//   GET  /state           -> { items, usage }
//   POST /open  {id}      -> records that an item was opened
//   PUT  /items {items}   -> replaces the list (edit mode)
//   POST /claim {code}    -> one-time: makes the caller the owner when no
//                            owner is set yet and code matches CLAIM_CODE

const ALLOWED_ORIGINS = ['https://bensonperry.com'];
const MAX_ITEMS = 300;
const JWKS_TTL_MS = 60 * 60 * 1000;

let jwksCache = { at: 0, keys: [] };

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = allowedOrigins(env).includes(origin) ? origin : ALLOWED_ORIGINS[0];
  return {
    'Access-Control-Allow-Origin': allowed,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function allowedOrigins(env) {
  const extra = String(env.EXTRA_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  return ALLOWED_ORIGINS.concat(extra);
}

function json(request, env, body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(request, env) },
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

async function getJwks(env, fetchImpl, force = false) {
  if (!force && jwksCache.keys.length && Date.now() - jwksCache.at < JWKS_TTL_MS) return jwksCache.keys;
  const res = await fetchImpl(env.CLERK_ISSUER.replace(/\/$/, '') + '/.well-known/jwks.json');
  if (!res.ok) throw new Error('could not load signing keys');
  const body = await res.json();
  jwksCache = { at: Date.now(), keys: body.keys || [] };
  return jwksCache.keys;
}

async function verifyClerkJwt(token, env, fetchImpl = fetch) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new Error('invalid token');
  const header = b64urlToJson(parts[0]);
  const payload = b64urlToJson(parts[1]);
  if (header.alg !== 'RS256') throw new Error('unsupported token algorithm');

  const now = Math.floor(Date.now() / 1000);
  if (!payload.exp || payload.exp < now - 5) throw new Error('token expired');
  if (payload.nbf && payload.nbf > now + 5) throw new Error('token not active');
  if (String(payload.iss || '') !== env.CLERK_ISSUER) throw new Error('token issuer is not allowed');
  if (payload.azp && !allowedOrigins(env).includes(payload.azp)) throw new Error('token origin is not allowed');

  let keys = await getJwks(env, fetchImpl);
  let jwk = keys.find(k => k.kid === header.kid);
  if (!jwk) {
    keys = await getJwks(env, fetchImpl, true);
    jwk = keys.find(k => k.kid === header.kid);
  }
  if (!jwk) throw new Error('unknown signing key');

  const key = await crypto.subtle.importKey(
    'jwk',
    jwk,
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['verify']
  );
  const signed = new TextEncoder().encode(parts[0] + '.' + parts[1]);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64urlToBytes(parts[2]), signed);
  if (!ok) throw new Error('invalid token signature');
  if (!payload.sub) throw new Error('token missing subject');
  return { userId: String(payload.sub) };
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

async function handle(request, env, ctx, deps = {}) {
  const fetchImpl = deps.fetch || fetch;
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(request, env) });

  const url = new URL(request.url);
  const authHeader = request.headers.get('Authorization') || '';
  let auth;
  try {
    auth = await verifyClerkJwt(authHeader.startsWith('Bearer ') ? authHeader.slice(7) : '', env, fetchImpl);
  } catch (err) {
    return json(request, env, { error: 'unauthorized', detail: err.message }, 401);
  }

  const owner = env.OWNER_USER_ID || (await env.LAUNCH.get('owner'));

  if (url.pathname === '/claim' && request.method === 'POST') {
    if (owner) return json(request, env, { error: owner === auth.userId ? 'already_owner' : 'already_claimed' }, 409);
    const body = await request.json().catch(() => ({}));
    if (!env.CLAIM_CODE || String(body.code || '') !== env.CLAIM_CODE) {
      return json(request, env, { error: 'bad_claim_code' }, 403);
    }
    await env.LAUNCH.put('owner', auth.userId);
    return json(request, env, { ok: true });
  }

  if (!owner) return json(request, env, { error: 'unclaimed' }, 403);
  if (owner !== auth.userId) return json(request, env, { error: 'not_owner' }, 403);

  if (url.pathname === '/state' && request.method === 'GET') {
    const [items, usage] = await Promise.all([readJson(env, 'items', []), readJson(env, 'usage', {})]);
    return json(request, env, { items, usage });
  }

  if (url.pathname === '/open' && request.method === 'POST') {
    const body = await request.json().catch(() => ({}));
    const id = String(body.id || '');
    if (!id) return json(request, env, { error: 'missing id' }, 400);
    const usage = await readJson(env, 'usage', {});
    const prev = usage[id] || { count: 0 };
    usage[id] = { last: Date.now(), count: (prev.count || 0) + 1 };
    await env.LAUNCH.put('usage', JSON.stringify(usage));
    return json(request, env, { ok: true, usage: usage[id] });
  }

  if (url.pathname === '/items' && request.method === 'PUT') {
    const body = await request.json().catch(() => ({}));
    let items;
    try {
      items = cleanItems(body.items);
    } catch (err) {
      return json(request, env, { error: err.message }, 400);
    }
    await env.LAUNCH.put('items', JSON.stringify(items));
    return json(request, env, { ok: true, items });
  }

  return json(request, env, { error: 'not found' }, 404);
}

export default {
  fetch(request, env, ctx) {
    return handle(request, env, ctx);
  },
};

export { handle, verifyClerkJwt, cleanItems };
