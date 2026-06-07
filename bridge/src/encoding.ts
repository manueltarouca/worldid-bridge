// Pure byte-encoding helpers shared by the handler and the Midnight clients.
//
// The DIDBinding contract circuit signature is bindDid(didId: Bytes<64>,
// nullifier: Bytes<32>). These helpers produce exactly those fixed-width
// Uint8Arrays from the wire formats the bridge receives:
//   - did       : a UTF-8 string, zero-padded to 64 bytes
//   - nullifier : a hex string (optionally 0x-prefixed) decoding to 32 bytes

const DID_MAX_BYTES = 64;
const NULLIFIER_BYTES = 32;

/**
 * UTF-8 encode `did` and zero-pad to exactly 64 bytes (the on-chain Bytes<64>
 * key size, matching midnames' DID key size). Throws if the DID is empty or its
 * UTF-8 encoding exceeds 64 bytes.
 */
export function didToBytes64(did: string): Uint8Array {
  if (typeof did !== "string" || did.length === 0) {
    throw new Error("did must be a non-empty string");
  }
  const utf8 = new TextEncoder().encode(did);
  if (utf8.length > DID_MAX_BYTES) {
    throw new Error(
      `did exceeds ${DID_MAX_BYTES} bytes when UTF-8 encoded (got ${utf8.length})`,
    );
  }
  const out = new Uint8Array(DID_MAX_BYTES);
  out.set(utf8); // remaining bytes stay zero (padding)
  return out;
}

/**
 * Decode a hex string (optional 0x prefix) into exactly 32 bytes. Throws if the
 * string is not valid hex or does not decode to 32 bytes — the contract's
 * nullifier is Bytes<32>, so a wrong length is a hard server-side invariant.
 */
export function hexToBytes32(hex: string): Uint8Array {
  if (typeof hex !== "string") {
    throw new Error("nullifier hex must be a string");
  }
  const stripped = hex.startsWith("0x") || hex.startsWith("0X") ? hex.slice(2) : hex;
  if (stripped.length === 0 || stripped.length % 2 !== 0) {
    throw new Error("nullifier hex has an invalid length");
  }
  if (!/^[0-9a-fA-F]+$/.test(stripped)) {
    throw new Error("nullifier is not a valid hex string");
  }
  const bytes = new Uint8Array(stripped.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(stripped.slice(i * 2, i * 2 + 2), 16);
  }
  if (bytes.length !== NULLIFIER_BYTES) {
    throw new Error(
      `nullifier must be ${NULLIFIER_BYTES} bytes (got ${bytes.length})`,
    );
  }
  return bytes;
}
