# Security Policy

## Status

**This is unaudited research software.** It runs on the Midnight **Preview**
testnet and is not intended for production or mainnet use. It has not been
through a formal security audit. Do not rely on it to protect anything of value.

## Reporting a vulnerability

Please report security issues by opening a **GitHub issue** on this repository.
For sensitive reports, open a minimal issue asking for a private channel rather
than disclosing details publicly.

There is no bug bounty.

## Trust model & known assumptions

The design deliberately moves World ID proof verification off-chain, because
World ID proofs are Groth16/BN254 and cannot be verified on-chain in Compact.
This creates a trusted off-chain component. The following assumptions hold:

- **The attester is trusted.** The bridge backend ("attester") holds a 32-byte
  secret (`ATTESTER_SECRET_KEY_HEX`) whose domain-separated hash is sealed
  on-chain as `attesterCommitment`. Anyone who holds this secret can submit
  `bindDid` transactions. The on-chain contract only proves *knowledge of the
  secret behind the commitment*; it does **not** and cannot verify the World ID
  proof itself. Custody of the attester key and the funded wallet `SEED` is a
  trust boundary.

- **The attester is honest about World verification.** Because verification
  happens off-chain, a malicious or compromised attester could bind a DID
  without a valid World ID proof, or to an arbitrary nullifier. The on-chain
  uniqueness guarantee (one DID per human) is only as strong as the attester's
  honesty in calling World's verify API and using the returned nullifier.

- **Orb-only credentials.** The bridge accepts only the `orb` credential
  identifier by default (`WORLD_ALLOWED_IDENTIFIERS`, enforced against
  `responses[0].identifier`). World ID maintains *independent* uniqueness sets
  per credential type, so accepting weaker credentials (e.g. device) would let
  one human bind multiple DIDs. Changing this default weakens the
  one-human-one-DID property.

- **The World verify success-body shape is assumed, not fully observed.** World
  ID 4.0 / the v4 verify API is new. The bridge extracts the nullifier and the
  `responses[0].identifier` from the success body based on the documented/observed
  shape; an undocumented change to that shape could affect parsing. Failures are
  passed through with World's own `code`/`detail`.

- **Secrets live only in `.env`.** `.env` is gitignored. Never commit real
  values for `WORLD_SIGNER_PRIVATE_KEY`, `ATTESTER_SECRET_KEY_HEX`, or `SEED`.
  All `VITE_*` values are public (baked into the browser bundle) and must never
  hold a secret.

## What is protected on-chain

The raw World ID nullifier never reaches the chain. Only a domain-separated
re-hash (`widbridge:nul:` prefix) is stored, so the on-chain value cannot be
correlated with the raw nullifier that World's API or other relying parties
observe. See the "Privacy model" section of the root [README](./README.md).
