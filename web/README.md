# @worldid-bridge/web

A lightweight single-page harness for the **World ID → Midnight DID bridge**.
See the root [README](../README.md) for the full architecture, privacy model,
and quickstart.

The user types/sees their Midnight DID, clicks **Verify with World ID** (the
[IDKit](https://docs.world.org/world-id) widget opens a QR for the World App /
simulator), and on a successful World ID proof the app POSTs
`{ did, worldProof }` to the bridge backend. The bridge is the attester that
submits the Midnight transaction — **this is not a wallet DApp**; there is no
Lace / wallet connector here.

## Run

This is a workspace member; install from the repo root so deps hoist into the
single shared `node_modules`:

```bash
# from the repo root: /Users/mt/code/research/midnight/worldid-bridge
npm install
```

Then start the dev server (fixed port 5173):

```bash
npm run dev -w @worldid-bridge/web
# open http://localhost:5173
```

Other scripts:

```bash
npm run build     -w @worldid-bridge/web   # tsc --noEmit + vite build
npm run typecheck -w @worldid-bridge/web   # tsc --noEmit
npm run preview   -w @worldid-bridge/web   # serve the production build
```

## Environment

Copy `.env.example` to `.env.local` (gitignored) and adjust. **All `VITE_*`
values are public client values — never put a secret here**; anything prefixed
`VITE_` is baked into the browser bundle.

| Variable | Default | Notes |
| --- | --- | --- |
| `VITE_WORLD_APP_ID` | `app_209a0c66ba9f23acb66c0dc285c9b8cb` | World app id (client-public) |
| `VITE_WORLD_ACTION` | `bind-did` | World ID action slug |
| `VITE_WORLD_ENVIRONMENT` | `staging` | `staging` (World ID simulator) or `production` (real Orb) |
| `VITE_BRIDGE_URL` | _(empty)_ | Empty → use the Vite dev proxy at `/bridge`. A full origin (e.g. `http://localhost:8790`) calls the bridge directly. |

## Dev server / CORS

The bridge runs on `:8790`. To avoid CORS, the Vite dev server proxies the
`/bridge` path prefix to `http://localhost:8790` (see `vite.config.ts`), and the
app calls the bridge through that proxy path by default (`bridgeBaseUrl` in
`src/idkit-config.ts`). Override the proxy target with the
`VITE_BRIDGE_PROXY_TARGET` env var when starting Vite, or set `VITE_BRIDGE_URL`
to a full origin to bypass the proxy entirely (the backend must then send
permissive CORS headers).

## IDKit config & staging/simulator wiring

All World ID widget inputs live in **one typed object**, `idkitConfig` in
`src/idkit-config.ts`, driven entirely by `import.meta.env.VITE_*`. The DID is
passed per-render as the IDKit `signal`, and an RP-signed `rp_context` is fetched
from the bridge (`fetchRpContext`) — the RP signing key stays server-side. To
flip this harness between the simulator and the real Orb you only touch env
values (no JSX edits):

- `VITE_WORLD_ENVIRONMENT=staging` → the World ID **simulator**; `production` →
  the real Orb,
- point `VITE_WORLD_APP_ID` / `VITE_WORLD_ACTION` at the matching app/action,
- (the bridge's own `WORLD_ENVIRONMENT` selects the matching verify endpoint on
  the backend side).

> **Simulator runbook:** open <http://localhost:5173>, click **Verify with World
> ID**, then paste/scan the QR into the
> [World ID simulator](https://simulator.worldcoin.org/) and **approve as Orb**.
> The bridge enforces Orb-only credentials by default.

## Bridge response handling

| Endpoint | Status | UI |
| --- | --- | --- |
| `POST /bind-did` | `200` `{ ok, did, txInfo }` | ✓ bound + `txId` / `contractAddress` / block |
| | `409` `{ ok:false, error }` | "This human is already bound to a DID" |
| | `400` `{ ok:false, code, detail }` / `{ error }` | World verification error (`code` / `detail`) |
| `GET /is-bound?did=…` | `200` `{ did, bound }` | bound / not bound |

A spinner + disabled buttons cover the ~20s proof + submit window. The raw IDKit
result is logged to the console and forwarded **verbatim** as `worldProof` — no
browser-side transform (the bridge handles the v4 verify call).
