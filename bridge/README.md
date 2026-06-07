# worldid-bridge / bridge

A small Node + TypeScript HTTP attester that bridges **World ID proof-of-personhood**
to a **Midnight DID binding**. It verifies a World ID v4 proof off-chain, then
records on-chain (via the `DIDBinding` Compact contract) that a DID is bound to a
unique human — enforcing one-DID-per-human through the World ID nullifier, without
revealing anything about the human.

No web framework: it uses Node's built-in `http` and global `fetch` only.

See the root [README](../README.md) for the full architecture, privacy model,
and quickstart, and [SECURITY.md](../SECURITY.md) for the attester trust
boundary.

## Endpoints

### `POST /bind-did`
Body: `{ "did": string, "worldProof": { ... } }`

1. Validates input (`did` non-empty, ≤ 64 UTF-8 bytes; `worldProof` present).
2. Forwards `worldProof` to the World ID v4 Verify API (`WORLD_VERIFY_ENDPOINT`)
   with `Content-Type: application/json` and a `User-Agent`. The bridge enforces
   `action = WORLD_ACTION` (and `protocol_version = "4.0"`) in the outgoing body,
   overriding any client-supplied value; the rest of `worldProof` is passed
   through. On HTTP `200` + `success: true`, it enforces that the proof's
   credential type (`responses[0].identifier`) is in `WORLD_ALLOWED_IDENTIFIERS`
   (**Orb-only by default**) — rejecting with `400 credential_not_allowed`
   *before* any nullifier is bound, because World's uniqueness sets are
   independent per credential type (otherwise one human could bind multiple DIDs
   by switching credential). It then extracts the `nullifier`.
3. Calls the contract circuit `bindDid(didId: Bytes<64>, nullifier: Bytes<32>)`:
   - `didId` = UTF-8 bytes of the DID, zero-padded to 64 bytes.
   - `nullifier` = the World nullifier hex decoded to 32 bytes (`0x` stripped).
4. Returns `{ ok: true, did, txInfo }`.

Responses:
| Status | When |
| ------ | ---- |
| `200`  | bound successfully |
| `400`  | bad input, World verify failure (passes through World's `code`/`detail`), **or** disallowed credential type (`code: credential_not_allowed`) |
| `409`  | contract rejected: `nullifier already used` or `DID already bound` |
| `502`  | server-side invariant broken (e.g. World returned a non-32-byte nullifier) |
| `500`  | unexpected error |

### `GET /is-bound?did=...`
Returns `{ did, bound }` (calls the contract `isBound` read circuit).

### `GET /healthz`
Returns `{ ok: true, rpStatusEndpoint }` (the configured `WORLD_RP_STATUS_ENDPOINT`).

## Environment

Config comes from env vars. The `start` / `smoke` scripts use
`node --env-file=../.env`, so the workspace-root `.env` is loaded automatically
(`.env` holds a real signer key — never commit or print it). There is no `dotenv`
dependency; `loadEnvFile()` in `src/config.ts` is a tiny KEY=VALUE fallback.

Public (always required):
| Var | Default | Notes |
| --- | ------- | ----- |
| `WORLD_VERIFY_ENDPOINT` | — | World v4 verify URL, e.g. `https://developer.world.org/api/v4/verify/rp_f47fbf0041c2b3fe` |
| `WORLD_ACTION` | `bind-did` | enforced into the verify request |
| `WORLD_ALLOWED_IDENTIFIERS` | `orb` | comma-separated, lower-cased allowed credential types; Orb-only by default (closes the multi-DID loophole) |
| `WORLD_RP_STATUS_ENDPOINT` | — | surfaced by `/healthz` |
| `PORT` | `8790` | listen port |

Live real-client path (required only for `npm start` / `npm run smoke`):
| Var | Default | Notes |
| --- | ------- | ----- |
| `ATTESTER_SECRET_KEY_HEX` | — | 32-byte attester secret (hex); the ZK witness behind the sealed `attesterCommitment` |
| `CONTRACT_ADDRESS` | — | deployed `DIDBinding` contract address |
| `SEED` | — | funded Preview wallet seed (hex) |
| `INDEXER` | `https://indexer.preview.midnight.network/api/v3/graphql` | |
| `INDEXER_WS` | `wss://indexer.preview.midnight.network/api/v3/graphql/ws` | |
| `NODE_RPC` | `https://rpc.preview.midnight.network` | |
| `PROOF_SERVER` | `http://127.0.0.1:6300` | local proof server |

## Scripts

```sh
npm test        # vitest run — uses the FakeMidnightClient, no network
npm run typecheck   # tsc --noEmit (CI path; SDK not required)
npm run build       # tsc -> dist/ (CI path; excludes the SDK-heavy live modules)
npm start           # run the server with the RealMidnightClient (live path, see below)
npm run smoke       # exercise the RealMidnightClient against Preview (live path)
```

### Dev-only tooling

These live under `scripts/` and are **for local development only** — not part of
the production runtime, and they contain no secrets:

- `scripts/mock-world.mjs` — a tiny local stand-in for World's v4 verify API
  (returns a configurable nullifier). Run with `node scripts/mock-world.mjs`
  (port from `MOCK_PORT`, default `8791`). Lets you exercise the bind /
  reuse-rejection / second-human flows without hitting World.
- `scripts/rp-context-probe.ts` — `npm run rp-context-probe`: starts the real
  server with the real `.env` RP signer but a `FakeMidnightClient`, so you can
  `curl /rp-context` to confirm RP signing works without the SDK-heavy live path.
  Never logs the signing key.

## Architecture

- `src/handler.ts` — the routed request handler, dependency-injected with
  `fetch` and a `MidnightClient`. This is the heart of the service and is fully
  covered by tests.
- `src/world.ts` — the World ID v4 verify call (action enforcement, nullifier
  extraction, failure passthrough).
- `src/encoding.ts` — `didToBytes64` / `hexToBytes32`.
- `src/types.ts` — the `MidnightClient` interface (`bindDid`, `isBound`).
- `src/fake-midnight-client.ts` — in-memory mirror of the contract semantics,
  throwing `nullifier already used` / `DID already bound` like the circuit's
  `assert`s. Used by all tests.
- `src/real-midnight-client.ts` — a **thin, fully-typed adapter** over a joined
  `DIDBinding` contract (in the CI typecheck path; no SDK import of its own).
- `src/real-bootstrap.ts` — the SDK-heavy live glue: warms a wallet, assembles
  providers (private state = the attester secret), joins the deployed contract,
  and returns a `RealMidnightClient`. **Excluded from the default typecheck**;
  exercised only by `npm start` / `npm run smoke`.

### Live real-client path

For v1, the real on-chain client is a thin adapter (`RealMidnightClient`) plus a
live-only bootstrap. The bootstrap reuses the proven, version-pinned wallet
helpers from `reference/example-counter/counter-cli/src/api.ts`
(`buildWalletAndWaitForFunds` / `createWalletAndMidnightProvider`) rather than
duplicating ~300 lines of SDK-version-coupled wallet code.

To run it:

```sh
npm install --include=optional        # pulls the pinned midnight-js 4.0.4 + wallet-sdk stack
( cd ../contract && npm install && npm run build )   # build @worldid-bridge/contract
npm link --prefix ../contract || ln -sfn ../../../contract node_modules/@worldid-bridge/contract
# ensure reference/example-counter is installed (supplies ts-node + wallet helpers)
npm start
```

The optional deps are **pinned exactly** to the workspace's `midnight-js 4.0.4`
stack and the contract's `compact-runtime 0.16.0` — do not float them. They are
declared as `optionalDependencies` so the test/typecheck CI path (which uses the
`FakeMidnightClient`) does not require the heavy SDK.

## Pending: World ID RP registration caveat

Live World ID verifications only succeed once the RP is **registered**. The
managed RP is registered on-chain asynchronously after creation; until
`GET https://developer.world.org/api/v4/rp-status` (`WORLD_RP_STATUS_ENDPOINT`)
reports `registered`, the World verify call will fail and `POST /bind-did`
returns `400` with World's `code`/`detail`. The bridge logic, encoding, and the
fake-backed end-to-end flow all work today; only live verification waits on
registration.
