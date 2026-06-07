# @worldid-bridge/contract

The **Compact `DIDBinding` smart contract** for the
[worldid-bridge](../README.md) project — it records on-chain that a `did:midnight`
DID is bound to a **unique human**, enforcing one-DID-per-human via a
domain-separated World ID nullifier, without revealing anything about the human.

See the root [README](../README.md) for the full architecture and privacy model,
and [SECURITY.md](../SECURITY.md) for the trust assumptions.

## What it does

`src/did-binding.compact` declares:

- **`attesterCommitment: Bytes<32>`** (`sealed`) — a constructor-only one-way hash
  of the off-chain attester's secret. The chain never sees the secret itself.
- **`usedNullifiers: Set<Bytes<32>>`** — spent, domain-separated nullifiers;
  enforces one DID per human.
- **`bindings: Map<Bytes<64>, Bytes<32>>`** — DID id → derived nullifier.
- **`bindDid(didId, nullifier)`** — proves knowledge of the attester secret,
  re-hashes the raw World ID nullifier with the `widbridge:nul:` domain prefix,
  rejects reused nullifiers / already-bound DIDs, and records the binding.
- **`isBound(didId)`** — read circuit: is this DID already bound?

The single witness, `attesterSecretKey()` (implemented in `src/witnesses.ts`),
feeds the attester's 32-byte secret into the ZK proof off-chain. A witness value
is confidential but **untrusted** — the real gate is the on-chain hash check.

## Build & test

```bash
# Compile the contract (requires a working Compact CLI / compact.sh — see the
# toolchain note in the root README; the wrapper currently lives outside this
# repo and is a known release gap). Produces src/managed/.
npm run compact      # compiler 0.31.0 / runtime 0.16.0 / pragma >= 0.23

npm run build        # tsc + copy managed/ and the .compact source into dist/
npm test             # vitest run — exercises the contract via the simulator
npm run typecheck    # tsc --noEmit
```

> The compiled `src/managed/` artifacts are **gitignored**. After cloning you
> must recompile before `npm run build` / `npm test` will work.

## Layout

| File | Purpose |
| ---- | ------- |
| `src/did-binding.compact` | the Compact contract source |
| `src/witnesses.ts` | the `attesterSecretKey` witness + `DIDBindingPrivateState` |
| `src/index.ts` | package entrypoint (re-exports the generated contract + witnesses) |
| `src/test/did-binding-simulator.ts` | a test harness driving the contract |
| `src/test/did-binding.test.ts` | Vitest unit tests |
| `src/managed/` | compiler output (gitignored; recompile on clone) |
