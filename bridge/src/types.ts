// Shared types for the bridge backend.

/** Opaque, JSON-serializable info about an on-chain bind transaction. */
export interface TxInfo {
  readonly txId: string | null;
  readonly blockHeight?: number | null;
  readonly contractAddress?: string | null;
}

/**
 * The on-chain surface the bridge needs from the DIDBinding contract.
 *
 * Two implementations exist:
 *   - RealMidnightClient : adapts the deployed contract via the midnight-js SDK.
 *   - FakeMidnightClient : in-memory mirror of the circuit semantics, for tests.
 *
 * The bind path must throw an Error whose message contains "nullifier already
 * used" or "DID already bound" to mirror the contract's assert() messages — the
 * handler maps those to HTTP 409.
 */
export interface MidnightClient {
  /**
   * Bind `didId` (Bytes<64>) to the unique human identified by `nullifier`
   * (the raw World ID nullifier, Bytes<32>). Resolves with tx info on success.
   * Throws on a reused nullifier or an already-bound DID.
   */
  bindDid(didId: Uint8Array, nullifier: Uint8Array): Promise<TxInfo>;

  /** Read circuit: is this DID id (Bytes<64>) already bound? */
  isBound(didId: Uint8Array): Promise<boolean>;
}
