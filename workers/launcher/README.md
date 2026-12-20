# launcher

API for `bensonperry.com/launch/`, a home-screen launcher for Benson's projects.
The static page holds no links; this Worker serves them from KV to the owner's
Clerk account only.

- Domain: `launch-api.bensonperry.com` (custom domain)
- KV: `LAUNCH` (keys `items`, `usage`, `owner`)
- Secret: `CLAIM_CODE`, used once by `/launch/?claim=<code>` to set the owner

Deploy:

```sh
cd workers/launcher
npx wrangler deploy
npx wrangler secret put CLAIM_CODE
npx wrangler kv key put --binding LAUNCH --remote items --path <seed.json>
```

Tests: `node --test scripts/__tests__/launch.test.js`
