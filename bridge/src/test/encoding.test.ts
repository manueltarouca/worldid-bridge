import { describe, it, expect } from "vitest";
import { didToBytes64, hexToBytes32 } from "../encoding.js";

describe("didToBytes64", () => {
  it("UTF-8 encodes and zero-pads a DID to exactly 64 bytes", () => {
    const did = "did:midnight:abc";
    const bytes = didToBytes64(did);
    expect(bytes).toHaveLength(64);
    // First N bytes are the UTF-8 of the DID...
    const utf8 = new TextEncoder().encode(did);
    expect(Array.from(bytes.slice(0, utf8.length))).toEqual(Array.from(utf8));
    // ...the rest are zero padding.
    expect(Array.from(bytes.slice(utf8.length))).toEqual(
      Array.from(new Uint8Array(64 - utf8.length)),
    );
  });

  it("round-trips back to the original DID string after trimming zeros", () => {
    const did = "did:midnight:abc";
    const bytes = didToBytes64(did);
    const trimmed = bytes.slice(0, bytes.indexOf(0));
    expect(new TextDecoder().decode(trimmed)).toBe(did);
  });

  it("accepts a DID that is exactly 64 UTF-8 bytes", () => {
    const did = "x".repeat(64);
    expect(didToBytes64(did)).toHaveLength(64);
  });

  it("throws on an empty DID", () => {
    expect(() => didToBytes64("")).toThrow();
  });

  it("throws on a DID longer than 64 UTF-8 bytes", () => {
    expect(() => didToBytes64("x".repeat(65))).toThrow();
  });

  it("counts multibyte characters by their UTF-8 length", () => {
    // 'é' is 2 bytes in UTF-8; 33 of them = 66 bytes > 64.
    expect(() => didToBytes64("é".repeat(33))).toThrow();
  });
});

describe("hexToBytes32", () => {
  it("decodes a 64-char hex string to 32 bytes", () => {
    const hex = "11".repeat(32);
    const bytes = hexToBytes32(hex);
    expect(bytes).toHaveLength(32);
    expect(Array.from(bytes)).toEqual(Array.from(new Uint8Array(32).fill(0x11)));
  });

  it("strips a 0x prefix", () => {
    const bytes = hexToBytes32("0x" + "ab".repeat(32));
    expect(bytes).toHaveLength(32);
    expect(bytes[0]).toBe(0xab);
  });

  it("throws when the decoded length is not 32 bytes", () => {
    expect(() => hexToBytes32("ab".repeat(16))).toThrow();
    expect(() => hexToBytes32("ab".repeat(33))).toThrow();
  });

  it("throws on non-hex input", () => {
    expect(() => hexToBytes32("zz".repeat(32))).toThrow();
  });
});
