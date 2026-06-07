// rp_context minting for World ID v4.
//
// The v4 IDKit widget needs an RP-signed `rp_context` object to build a
// ProofRequest. The RP's ECDSA signing key signs a nonce + timestamps (+ the
// action), proving to World App that the request originates from a registered
// relying party. We mint it server-side so the secret signing key never
// reaches the browser.
//
// We use the LOCAL signer from `@worldcoin/idkit-server` (re-exported by
// idkit-core). `signRequest({ signingKeyHex, action })` returns
//   { sig, nonce, createdAt, expiresAt }  (camelCase)
// and the widget's `RpContext` prop type (from idkit-core) expects
//   { rp_id, nonce, created_at, expires_at, signature }  (snake_case).
// So we map field names here. The `rp_id` is not part of the signed payload;
// it is metadata the widget forwards.
//
// NEVER log the signing key.

import { signRequest } from "@worldcoin/idkit-core";
import type { RpContext } from "@worldcoin/idkit-core";

/** Mint a signed rp_context for the given action. */
export function mintRpContext(args: {
  rpId: string;
  action: string;
  signingKeyHex: string;
  /** Optional time-to-live (seconds) for the context. idkit-server default is 300. */
  ttl?: number;
}): RpContext {
  const { rpId, action, signingKeyHex, ttl } = args;

  // Local, pure-JS RP signing (no WASM). The action is hashed to a field
  // element and appended to the signed message — required for uniqueness
  // (non-session) proofs.
  const signed = signRequest({ signingKeyHex, action, ttl });

  // Map idkit-server's camelCase output to the widget's snake_case RpContext.
  return {
    rp_id: rpId,
    nonce: signed.nonce,
    created_at: signed.createdAt,
    expires_at: signed.expiresAt,
    signature: signed.sig,
  };
}
