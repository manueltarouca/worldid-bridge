import { describe, it, expect } from "vitest";
import { FakeMidnightClient } from "../fake-midnight-client.js";

const did = (s: string) => {
  const b = new Uint8Array(64);
  b.set(new TextEncoder().encode(s));
  return b;
};
const nul = (fill: number) => new Uint8Array(32).fill(fill);

describe("FakeMidnightClient (mirrors DIDBinding circuit semantics)", () => {
  it("binds a DID and reports isBound true afterward", async () => {
    const c = new FakeMidnightClient();
    expect(await c.isBound(did("alice"))).toBe(false);
    await c.bindDid(did("alice"), nul(0x11));
    expect(await c.isBound(did("alice"))).toBe(true);
  });

  it("throws 'nullifier already used' when the same human binds twice", async () => {
    const c = new FakeMidnightClient();
    await c.bindDid(did("alice"), nul(0x11));
    await expect(c.bindDid(did("bob"), nul(0x11))).rejects.toThrow(
      /nullifier already used/,
    );
    expect(await c.isBound(did("bob"))).toBe(false);
  });

  it("throws 'DID already bound' when the same DID is bound twice", async () => {
    const c = new FakeMidnightClient();
    await c.bindDid(did("alice"), nul(0x11));
    await expect(c.bindDid(did("alice"), nul(0x22))).rejects.toThrow(
      /DID already bound/,
    );
  });

  it("allows two humans to bind two DIDs", async () => {
    const c = new FakeMidnightClient();
    await c.bindDid(did("alice"), nul(0x11));
    await c.bindDid(did("bob"), nul(0x22));
    expect(await c.isBound(did("alice"))).toBe(true);
    expect(await c.isBound(did("bob"))).toBe(true);
  });
});
