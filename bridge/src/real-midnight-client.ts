// RealMidnightClient — adapts the deployed DIDBinding contract to the
// MidnightClient interface via the midnight-js SDK.
//
// IMPORTANT: this module imports the midnight-js SDK and the compiled contract.
// Those deps are NOT installed in the bridge's CI/test path (tests use the
// FakeMidnightClient), so this file is EXCLUDED from the default tsconfig and is
// only exercised by scripts/smoke.ts against a live Preview deployment. It is
// kept thin: all heavy wallet/provider bootstrap lives in smoke.ts (which reuses
// the proven helpers in reference/.../api.ts), following the agent-backend.ts
// and deploy-preview.ts patterns. This adapter just wraps an already-joined
// contract's callTx / read surface.
//
// Version coherence: the SDK versions used here MUST match the workspace's
// pinned midnight-js 4.0.4 (see reference/example-counter/counter-cli — the
// monorepo root pins @midnight-ntwrk/midnight-js 4.0.4 and friends). smoke.ts
// installs/resolves them; do NOT float versions.
import type { MidnightClient, TxInfo } from "./types.js";

/**
 * The subset of a midnight-js DeployedContract this adapter needs. Kept
 * structural so we don't hard-depend on the SDK's exact generic types here
 * (the concrete types are pinned where the contract is joined, in smoke.ts).
 */
export interface DeployedDIDBinding {
  callTx: {
    bindDid(
      didId: Uint8Array,
      nullifier: Uint8Array,
    ): Promise<{ public: { txId: string; blockHeight?: bigint | number } }>;
  };
  deployTxData: { public: { contractAddress: string } };
}

/** A read provider for querying the on-chain ledger (indexerPublicDataProvider). */
export interface PublicDataProvider {
  queryContractState(
    address: string,
  ): Promise<{ data: unknown } | null>;
}

/** Reads the `bindings` map membership from a queried ledger state. */
export type LedgerReader = (data: unknown) => {
  bindings: { member(key: Uint8Array): boolean };
};

export interface RealMidnightClientDeps {
  /** A contract joined via findDeployedContract(...) in smoke.ts. */
  contract: DeployedDIDBinding;
  /** indexerPublicDataProvider(...) for read-only isBound queries. */
  publicDataProvider: PublicDataProvider;
  /** DIDBinding.ledger from @worldid-bridge/contract. */
  ledger: LedgerReader;
  /** The deployed contract address (for ledger queries). */
  contractAddress: string;
}

export class RealMidnightClient implements MidnightClient {
  constructor(private readonly deps: RealMidnightClientDeps) {}

  async bindDid(didId: Uint8Array, nullifier: Uint8Array): Promise<TxInfo> {
    // The contract's assert() messages ("nullifier already used" / "DID already
    // bound") surface as thrown Errors here; the handler maps them to HTTP 409.
    const tx = await this.deps.contract.callTx.bindDid(didId, nullifier);
    const bh = tx.public.blockHeight;
    return {
      txId: tx.public.txId,
      blockHeight: bh === undefined ? null : Number(bh),
      contractAddress: this.deps.contract.deployTxData.public.contractAddress,
    };
  }

  async isBound(didId: Uint8Array): Promise<boolean> {
    const state = await this.deps.publicDataProvider.queryContractState(
      this.deps.contractAddress,
    );
    if (state == null) return false;
    return this.deps.ledger(state.data).bindings.member(didId);
  }
}
