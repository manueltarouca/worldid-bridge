// Live smoke test for the RealMidnightClient against a deployed Preview
// contract. NOT part of CI/tests — it warms a real wallet and talks to the
// Preview indexer / proof server.
//
// Run: node --env-file=../.env --experimental-strip-types scripts/smoke.ts
// Requires: SEED, CONTRACT_ADDRESS, ATTESTER_SECRET_KEY_HEX and a running local
// proof server (PROOF_SERVER, default http://127.0.0.1:6300).
//
// By default it only performs a read (isBound) so it is side-effect free. To
// also exercise an on-chain bind, set:
//   SMOKE_DID=did:midnight:smoke-<unique>
//   SMOKE_NULLIFIER_HEX=<64 hex chars>   (a fresh, unused 32-byte nullifier)
import { buildRealMidnightClient } from "../src/real-bootstrap.js";
import { didToBytes64, hexToBytes32 } from "../src/encoding.js";

const sampleDid = process.env.SMOKE_DID ?? "did:midnight:smoke-readonly";

console.log("=== bridge real-client smoke (Preview) ===");
const client = await buildRealMidnightClient();
console.log("real client ready; querying isBound...");

const boundBefore = await client.isBound(didToBytes64(sampleDid));
console.log(`isBound(${sampleDid}) = ${boundBefore}`);

if (process.env.SMOKE_DID && process.env.SMOKE_NULLIFIER_HEX) {
  console.log(`binding ${sampleDid} on-chain (this submits a real tx)...`);
  const txInfo = await client.bindDid(
    didToBytes64(sampleDid),
    hexToBytes32(process.env.SMOKE_NULLIFIER_HEX),
  );
  console.log("bindDid txInfo:", txInfo);
  const boundAfter = await client.isBound(didToBytes64(sampleDid));
  console.log(`isBound(${sampleDid}) after = ${boundAfter}`);
} else {
  console.log(
    "set SMOKE_DID + SMOKE_NULLIFIER_HEX to exercise an on-chain bind (skipped).",
  );
}

process.exit(0);
