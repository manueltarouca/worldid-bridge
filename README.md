# worldid-bridge — World ID → Midnight DID binding

> [!NOTE]
> This project is built on the Midnight Network.

Bind a **unique human** (a [World ID](https://docs.world.org) Orb
proof-of-personhood) to a self-sovereign **`did:midnight` DID**, privately. The
raw World ID nullifier never touches the chain — only a domain-separated re-hash
of it is stored — and a [Compact](https://docs.midnight.network) smart contract
on Midnight enforces **one-human-one-DID** via an on-chain nullifier set. The
result: a verifiable "this DID belongs to a distinct real person" claim, with no
way to correlate the on-chain record back to the human or to the World ID
nullifier other systems observe.

## Contents

- [Architecture](#architecture)
- [Privacy model](#privacy-model)
- [Repository layout](#repository-layout)
- [Quickstart](#quickstart)
- [Status](#status)
- [Tech stack](#tech-stack)
- [License](#license)

## Architecture

```
  ┌─────────────────────────┐
  │ Browser (web/)          │
  │ Vite + React + IDKit v4 │
  │  • shows did:midnight    │
  │  • Verify w/ World ID    │
  └───────────┬─────────────┘
              │ GET /rp-context?action=bind-did   (bridge signs with RP key)
              │ POST /bind-did { did, worldProof }
              ▼
  ┌─────────────────────────────────────────────┐
  │ Bridge (bridge/) — the off-chain "attester"  │
  │ Node http + fetch, no web framework          │
  │  1. mint signed v4 rp_context (RP signer key) │
  │  2. verify proof ─────────────┐               │
  │  3. enforce Orb-only          │               │
  │  4. submit bindDid ───────┐   │               │
  └───────────────────────────┼───┼──────────────┘
                              │   │
       ┌──────────────────────┘   └────────────────────────┐
       ▼                                                    ▼
  ┌──────────────────────────────┐        ┌───────────────────────────────────┐
  │ World ID /api/v4/verify       │        │ Compact DIDBinding (contract/)     │
  │ env = staging (simulator)     │        │ on Midnight Preview                │
  │ Orb-only, signal = the DID    │        │  bindDid(didId, nullifier):        │
  │ → returns the raw nullifier   │        │   • attester gate (sealed commit)  │
  └──────────────────────────────┘        │   • derive domain-sep nullifier    │
                                           │   • usedNullifiers: Set<Bytes<32>> │
                                           │   • bindings: Map<DID, nullifier>  │
                                           └───────────────────────────────────┘
```

The pipeline: the browser renders the user's `did:midnight` DID and opens the
IDKit widget; the bridge mints a signed `rp_context` for the managed v4 RP, the
user produces a World ID proof (real Orb, or the World ID simulator in
`staging`), the bridge forwards that proof to World's verify API (enforcing the
configured `action`, `protocol_version 4.0`, and **Orb-only** credentials), and
on success extracts the nullifier and submits the Compact `bindDid` circuit on
Midnight Preview. The DID is passed to World as the proof `signal`, binding the
proof to that specific DID.

## Privacy model

**On-chain (public ledger state):**

- the DID id (`Bytes<64>`, a deliberately queryable identifier — see `isBound`),
- a **domain-separated** nullifier: `persistentHash(["widbridge:nul:", raw])`,
  stored in `usedNullifiers` and mapped from the DID in `bindings`,
- `attesterCommitment`: a sealed, constructor-only one-way hash of the attester
  secret.

**Hidden (never on-chain):**

- the **raw World ID nullifier** — only its `widbridge:nul:`-prefixed re-hash is
  stored, so the on-chain value cannot be correlated with the raw nullifier
  World's API or other relying parties see,
- the **human's identity** — World ID reveals only proof-of-personhood + a
  nullifier; nothing identifying ever reaches the bridge or the chain,
- the **attester secret** — it enters the circuit as a private witness; only its
  domain-separated hash (`attesterCommitment`) is sealed at deploy.

**Attester trust boundary.** World ID proofs are Groth16 over BN254 and **cannot
be verified on-chain in Compact** — hence the bridge. The off-chain attester
holds the sealed attester key (`ATTESTER_SECRET_KEY_HEX`) and the funded wallet
seed; the contract's on-chain gate (`attesterCommitment == attesterKey(
attesterSecretKey())`) only proves *knowledge of that secret*, not the validity
of the World proof. The attester is therefore a trusted component. See
[SECURITY.md](./SECURITY.md).

**Orb-only enforcement and why.** The bridge accepts only the `orb` credential
identifier (`responses[0].identifier === "orb"`, configurable via
`WORLD_ALLOWED_IDENTIFIERS`, default `orb`). World ID maintains *independent*
uniqueness sets per credential type, so accepting a weaker credential (e.g.
device) would let a single human bind multiple DIDs — breaking the
one-human-one-DID guarantee.

## Repository layout

| Path        | What it is |
| ----------- | ---------- |
| `contract/` | The Compact `DIDBinding` contract (`src/did-binding.compact`), its TypeScript witnesses (`src/witnesses.ts`), a simulator + Vitest tests, and the compiled `managed/` artifacts (gitignored — recompile on clone). |
| `bridge/`   | The Node + TypeScript attester backend: World v4 verify, Orb-only enforcement, nullifier extraction, RP-context signing, and the Midnight client that submits `bindDid`. No web framework — Node `http` + `fetch` only. |
| `web/`      | A Vite + React single-page frontend using World [IDKit](https://docs.world.org/world-id) v4. Not a wallet DApp; it just produces a World proof and POSTs it to the bridge. |
| root        | npm workspaces wiring the three packages together, with `overrides` pinning a single physical copy of each stateful `@midnight-ntwrk` package. |

## Quickstart

### Prerequisites

- **Node** (with npm workspaces).
- **Docker** — the Compact toolchain runs in a container (see the compile note
  below).
- A local **Midnight proof server** on `:6300` (e.g.
  `http://127.0.0.1:6300`).
- A **funded Preview wallet seed** (the attester submits transactions with it).
- A **World ID Developer Portal app** with a managed v4 RP (provides the app id,
  RP id, verify/rp-status endpoints, and the RP signer key).

> **Compact toolchain (Docker).** The contract is compiled with the Compact
> compiler `0.31.0` against runtime `0.16.0` (pragma `language_version >= 0.23`).
> In the original development environment the compiler is invoked through a
> Docker wrapper script (`compact.sh`). **That wrapper currently lives *outside*
> this repository**, and `contract/package.json`'s `compact` script references
> `../../compact.sh` — so as a standalone clone this repo does **not** ship a
> working compile step out of the box. Consumers need to provide the
> [Compact CLI](https://docs.midnight.network) (or an equivalent Docker wrapper)
> and point the `compact` npm script at it before running
> `npm run compile`. This is a known release gap (see [Status](#status)).

### 1. Configure environment

```bash
cp .env.example .env
# then fill in the SECRET values (everything else in .env.example is public):
#   WORLD_SIGNER_PRIVATE_KEY   — RP signing key (shown once at RP creation)
#   ATTESTER_SECRET_KEY_HEX    — 32-byte hex; sealed as attesterCommitment
#   SEED                       — funded Preview wallet seed
```

`.env` is gitignored. The public values (`WORLD_APP_ID`, `WORLD_RP_ID`,
`CONTRACT_ADDRESS`, endpoints) are pre-filled in `.env.example`.

For the frontend, copy `web/.env.example` to `web/.env.local` (all `VITE_*`
values are public client values — never put a secret there).

### 2. Install & compile

```bash
npm install                                   # hoists the shared node_modules

# Compile the Compact contract (requires a working Compact CLI / compact.sh —
# see the toolchain note above). Produces contract/src/managed/.
npm run compile                               # = npm run compact -w @worldid-bridge/contract

# Build the contract package (also copies managed/ into dist/)
npm run build -w @worldid-bridge/contract
```

### 3. Run the bridge and the frontend

```bash
# Terminal 1 — start the attester backend (loads ../.env, uses the real Midnight client)
npm run start -w @worldid-bridge/bridge       # listens on :8790

# Terminal 2 — start the frontend dev server
npm run dev -w @worldid-bridge/web            # http://localhost:5173
```

### 4. Bind a DID (World ID simulator runbook)

1. Open <http://localhost:5173>.
2. Confirm the displayed `did:midnight` DID, then click **Verify with World ID**.
3. The IDKit widget shows a QR code. Open the
   [World ID simulator](https://simulator.worldcoin.org/) and paste the QR
   payload (or scan it).
4. **Approve as Orb** in the simulator.
5. On success, the browser POSTs `{ did, worldProof }` to the bridge, which
   verifies the proof (staging), enforces Orb-only, and submits `bindDid` on
   Preview. The UI shows the resulting tx info; a second attempt with the same
   human is rejected (`nullifier already used`).

Useful dev tooling (both **dev-only**, no secrets):
`bridge/scripts/mock-world.mjs` (a local stand-in for World's verify API) and
`bridge/scripts/rp-context-probe.ts` (curl `/rp-context` against the real RP
signer without the SDK-heavy live path). See [bridge/README.md](./bridge/README.md).

## Status

- **Research project** on Midnight **Preview** (testnet). **Not audited. Not for
  production or mainnet. No real-value tokens.**
- Deployed `DIDBinding` contract address on Preview:
  `45396d35d7b02750aa1d267315fd115ea17fd006f68e8b9ff14feeb91668c4d9`
- The real-proof end-to-end flow (World ID proof → on-chain `bindDid` on Preview)
  **has passed**.
- **Known release gaps:**
  - The Compact `compact.sh` wrapper lives *outside* this repo; `npm run compile`
    will not work on a fresh clone until a Compact CLI / wrapper is supplied (see
    the toolchain note in [Quickstart](#quickstart)).
  - The compiled `contract/src/managed/` artifacts are gitignored, so the
    contract must be recompiled after cloning.

## Tech stack

- [Midnight Network](https://midnight.network) — privacy-preserving L1; Preview
  testnet.
- [Compact](https://docs.midnight.network) — Midnight's smart-contract language
  (compiler `0.31.0` / runtime `0.16.0`).
- [World ID](https://docs.world.org) — proof-of-personhood (IDKit v4, v4 verify
  API).
- Node + TypeScript (bridge), Vite + React (web).

## License

[Apache-2.0](./LICENSE) © 2026 Manuel Tarouca. Portions of the bridge wallet
bootstrap are adapted from
[midnightntwrk/example-counter](https://github.com/midnightntwrk/example-counter)
(Apache-2.0); see [NOTICE](./NOTICE).
