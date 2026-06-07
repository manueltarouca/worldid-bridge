import { DIDBindingSimulator } from "./did-binding-simulator.js";
import { setNetworkId } from "@midnight-ntwrk/midnight-js-network-id";
import { describe, it, expect } from "vitest";

setNetworkId("undeployed");

// 32-byte attester secrets.
const attesterSecret = new Uint8Array(32).fill(0xa7);
const wrongAttesterSecret = new Uint8Array(32).fill(0xb8);

// World ID nullifiers (Bytes<32>) — distinct humans.
const nullifierHuman1 = new Uint8Array(32).fill(0x11);
const nullifierHuman2 = new Uint8Array(32).fill(0x22);

// DID ids (Bytes<64>, matching midnames' DID key size).
const didAlice = new Uint8Array(64).fill(0x01);
const didBob = new Uint8Array(64).fill(0x02);

describe("DIDBinding smart contract", () => {
  it("seals a non-zero 32-byte attester commitment at deploy", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    const l = sim.getLedger();
    expect(l.attesterCommitment).toHaveLength(32);
    expect(l.attesterCommitment).not.toEqual(new Uint8Array(32));
  });

  it("derives the attester commitment deterministically from the secret", () => {
    const a1 = new DIDBindingSimulator(attesterSecret);
    const a2 = new DIDBindingSimulator(attesterSecret);
    expect(a1.getLedger().attesterCommitment).toEqual(
      a2.getLedger().attesterCommitment,
    );
    const b = new DIDBindingSimulator(wrongAttesterSecret);
    expect(b.getLedger().attesterCommitment).not.toEqual(
      a1.getLedger().attesterCommitment,
    );
  });

  it("binds a DID and reports isBound true afterward", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    expect(sim.isBound(didAlice)).toBe(false);
    sim.bindDid(didAlice, nullifierHuman1);
    expect(sim.isBound(didAlice)).toBe(true);
    // A different, unbound DID is still false.
    expect(sim.isBound(didBob)).toBe(false);
  });

  it("stores a derived nullifier that differs from the raw World ID nullifier (domain separation)", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    sim.bindDid(didAlice, nullifierHuman1);
    const stored = sim.getLedger().bindings.lookup(didAlice);
    // The on-chain value must NOT equal the raw nullifier handed to other systems.
    expect(stored).not.toEqual(nullifierHuman1);
    expect(stored).toHaveLength(32);
    // And it must be recorded in the spent-nullifier set (under the derived value).
    expect(sim.getLedger().usedNullifiers.member(stored)).toBe(true);
    // The raw nullifier itself is NOT in the set.
    expect(sim.getLedger().usedNullifiers.member(nullifierHuman1)).toBe(false);
  });

  it("REJECTS a second DID that reuses the same human's nullifier (one DID per human)", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    sim.bindDid(didAlice, nullifierHuman1);
    expect(() => sim.bindDid(didBob, nullifierHuman1)).toThrow(
      /nullifier already used/,
    );
    // Bob was not bound.
    expect(sim.isBound(didBob)).toBe(false);
  });

  it("REJECTS binding the same DID twice", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    sim.bindDid(didAlice, nullifierHuman1);
    // Same DID, even a fresh human nullifier, must be rejected.
    expect(() => sim.bindDid(didAlice, nullifierHuman2)).toThrow(
      /DID already bound/,
    );
  });

  it("allows two different humans to bind two different DIDs", () => {
    const sim = new DIDBindingSimulator(attesterSecret);
    sim.bindDid(didAlice, nullifierHuman1);
    sim.bindDid(didBob, nullifierHuman2);
    expect(sim.isBound(didAlice)).toBe(true);
    expect(sim.isBound(didBob)).toBe(true);
  });

  it("REJECTS bindDid when a wrong attester secret is supplied", () => {
    const sim = new DIDBindingSimulator(attesterSecret); // commitment bound to attesterSecret
    sim.useAttesterSecret(wrongAttesterSecret); // caller only knows the wrong secret
    expect(() => sim.bindDid(didAlice, nullifierHuman1)).toThrow(
      /not the attester/,
    );
    // Nothing was recorded.
    expect(sim.isBound(didAlice)).toBe(false);
  });
});
