// In-memory MidnightClient for tests. Mirrors the observable semantics of the
// DIDBinding circuit:
//   - usedNullifiers : a Set that rejects a reused human (one DID per human)
//   - bindings       : a Map that rejects an already-bound DID
//
// The real contract domain-separates and re-hashes the nullifier before storing
// it; the fake keys its set on the raw nullifier bytes, which preserves the
// "same human → already used" behaviour the handler relies on. The thrown Error
// messages match the contract's assert() strings exactly so the handler's 409
// mapping is exercised the same way it would be against the real contract.
import type { MidnightClient, TxInfo } from "./types.js";

const toKey = (b: Uint8Array): string => Buffer.from(b).toString("hex");

export class FakeMidnightClient implements MidnightClient {
  private readonly usedNullifiers = new Set<string>();
  private readonly bindings = new Map<string, string>();
  private txCounter = 0;

  async bindDid(didId: Uint8Array, nullifier: Uint8Array): Promise<TxInfo> {
    const nulKey = toKey(nullifier);
    const didKey = toKey(didId);
    // Order matches the circuit: nullifier check first, then DID check.
    if (this.usedNullifiers.has(nulKey)) {
      throw new Error("nullifier already used");
    }
    if (this.bindings.has(didKey)) {
      throw new Error("DID already bound");
    }
    this.usedNullifiers.add(nulKey);
    this.bindings.set(didKey, nulKey);
    this.txCounter += 1;
    return {
      txId: `fake-tx-${this.txCounter}`,
      blockHeight: this.txCounter,
      contractAddress: "fake-contract",
    };
  }

  async isBound(didId: Uint8Array): Promise<boolean> {
    return this.bindings.has(toKey(didId));
  }
}
