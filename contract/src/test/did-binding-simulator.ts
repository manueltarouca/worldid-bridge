// Test simulator for the DIDBinding contract (mirrors the reference
// private-counter-simulator.ts). Constructed with the attester secret;
// `useAttesterSecret` lets a test swap in a different witness secret to exercise
// the unauthorized (wrong-attester) path.
import {
  type CircuitContext,
  sampleContractAddress,
  createConstructorContext,
  createCircuitContext,
} from "@midnight-ntwrk/compact-runtime";
import {
  Contract,
  type Ledger,
  ledger,
} from "../managed/did-binding/contract/index.js";
import { type DIDBindingPrivateState, witnesses } from "../witnesses.js";

export class DIDBindingSimulator {
  readonly contract: Contract<DIDBindingPrivateState>;
  circuitContext: CircuitContext<DIDBindingPrivateState>;

  constructor(attesterSecretKey: Uint8Array) {
    this.contract = new Contract<DIDBindingPrivateState>(witnesses);
    const { currentPrivateState, currentContractState, currentZswapLocalState } =
      this.contract.initialState(
        createConstructorContext({ attesterSecretKey }, "0".repeat(64)),
      );
    this.circuitContext = createCircuitContext(
      sampleContractAddress(),
      currentZswapLocalState,
      currentContractState,
      currentPrivateState,
    );
  }

  public getLedger(): Ledger {
    return ledger(this.circuitContext.currentQueryContext.state);
  }

  public getPrivateState(): DIDBindingPrivateState {
    return this.circuitContext.currentPrivateState;
  }

  /** Swap the witness secret to simulate a different (unauthorized) caller. */
  public useAttesterSecret(attesterSecretKey: Uint8Array): void {
    this.circuitContext = {
      ...this.circuitContext,
      currentPrivateState: { attesterSecretKey },
    };
  }

  /** Bind a DID id to the unique human identified by `nullifier`. */
  public bindDid(didId: Uint8Array, nullifier: Uint8Array): Ledger {
    this.circuitContext = this.contract.impureCircuits.bindDid(
      this.circuitContext,
      didId,
      nullifier,
    ).context;
    return ledger(this.circuitContext.currentQueryContext.state);
  }

  /** Read circuit: is this DID id already bound? */
  public isBound(didId: Uint8Array): boolean {
    return this.contract.impureCircuits.isBound(this.circuitContext, didId)
      .result;
  }
}
