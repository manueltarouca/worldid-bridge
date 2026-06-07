// Witness implementation for the DIDBinding contract.
//
// The single witness, `attesterSecretKey`, feeds the off-chain bridge backend's
// (the "attester") 32-byte secret into the ZK proof. It lives here, off-chain,
// in the attester's process and NEVER reaches the ledger. The contract only ever
// sees a domain-separated hash of it (the sealed `attesterCommitment`), and every
// state-changing circuit proves knowledge of the pre-image inside the ZK proof.
//
// Trust boundary note: a witness value is confidential but UNTRUSTED by the
// contract. The real gate is the on-chain hash check
// (`attesterCommitment == attesterKey(attesterSecretKey())`), not the witness
// itself — anyone can supply any witness, but only the true secret produces the
// committed hash.
import { type WitnessContext } from '@midnight-ntwrk/compact-runtime';
import { type Ledger } from './managed/did-binding/contract/index.js';

// Private state = the 32-byte attester secret, persisted locally by the backend.
export type DIDBindingPrivateState = {
  readonly attesterSecretKey: Uint8Array;
};

export const createDIDBindingPrivateState = (
  attesterSecretKey: Uint8Array,
): DIDBindingPrivateState => ({ attesterSecretKey });

export const witnesses = {
  attesterSecretKey(
    context: WitnessContext<Ledger, DIDBindingPrivateState>,
  ): [DIDBindingPrivateState, Uint8Array] {
    return [context.privateState, context.privateState.attesterSecretKey];
  },
};
