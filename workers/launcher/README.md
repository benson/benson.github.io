# launcher

API for `bensonperry.com/launch/`, a home-screen launcher for Benson's projects.
The static page holds no links; this Worker serves them from KV.

Cloudflare Access app "launch" protects `bensonperry.com/launch` (page and API),
allows only Benson's Google account, and keeps sessions for a month. The Worker
runs on `bensonperry.com/launch/api/*` and verifies the Access JWT (issuer =
team domain, audience = `ACCESS_AUD`) on every request.

- KV: `LAUNCH` (keys `items`, `usage`)

Deploy:

```sh
cd workers/launcher
npx wrangler deploy
npx wrangler kv key put --binding LAUNCH --remote items --path <seed.json>
```

Tests: `node --test scripts/__tests__/launch.test.js`
