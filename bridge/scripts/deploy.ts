// Deploy DIDBinding to Midnight Preview with the attester secret as initial
// private state, then read back the sealed attesterCommitment as deploy
// evidence. Modeled on reference/.../deploy-agent-registry-preview.ts (which
// passes initial private state via deployContract).
//
// Run via the bridge `deploy` npm script (ts-node/esm loader + --env-file=../.env).
// Requires: SEED (funded wallet), ATTESTER_SECRET_KEY_HEX, a running proof
// server (PROOF_SERVER, default http://127.0.0.1:6300).
//
// On success prints `CONTRACT_ADDRESS=<addr>` on its own line (the caller
// appends this to .env). NEVER logs the attester secret.
import path from "node:path";
import { Buffer } from "node:buffer";
import { fileURLToPath } from "node:url";

import { deployContract } from "@midnight-ntwrk/midnight-js/contracts";
import { httpClientProofProvider } from "@midnight-ntwrk/midnight-js-http-client-proof-provider";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import { NodeZkConfigProvider } from "@midnight-ntwrk/midnight-js-node-zk-config-provider";
import { levelPrivateStateProvider } from "@midnight-ntwrk/midnight-js-level-private-state-provider";
import { CompiledContract } from "@midnight-ntwrk/compact-js";

import { DIDBinding, witnesses } from "@worldid-bridge/contract";

import * as wallet from "../src/midnight/wallet.js";
// PreviewConfig's constructor calls setNetworkId('preview') on the single
// hoisted @midnight-ntwrk/midnight-js-network-id copy that every consumer in
// this repo resolves (wallet helpers + midnight-js-contracts deployContract
// alike), so one call configures all of them.
import { PreviewConfig } from "../src/midnight/config.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));

const SEED = process.env.SEED;
if (!SEED) {
  console.error("Set SEED (a funded Preview wallet seed).");
  process.exit(1);
}
const attesterSecretKeyHex = process.env.ATTESTER_SECRET_KEY_HEX;
if (!attesterSecretKeyHex) {
  console.error("Set ATTESTER_SECRET_KEY_HEX.");
  process.exit(1);
}
const attesterSecretKey = Uint8Array.from(
  Buffer.from(attesterSecretKeyHex.replace(/^0x/i, ""), "hex"),
);
if (attesterSecretKey.length !== 32) {
  console.error(
    `ATTESTER_SECRET_KEY_HEX must decode to 32 bytes (got ${attesterSecretKey.length}).`,
  );
  process.exit(1);
}

// Instantiating PreviewConfig sets the network id ('preview') on the single
// hoisted network-id singleton and supplies the Preview indexer/node/proof-server
// URIs.
const cfg = new PreviewConfig();

console.log("\n=== Midnight Preview deploy: DIDBinding ===\n");

const zkPath = path.resolve(
  currentDir,
  "..",
  "..",
  "contract",
  "src",
  "managed",
  "did-binding",
);
const compiled = CompiledContract.make(
  "did-binding",
  (DIDBinding as any).Contract,
).pipe(
  CompiledContract.withWitnesses(witnesses),
  CompiledContract.withCompiledFileAssets(zkPath),
);

const walletCtx = await wallet.buildWalletAndWaitForFunds(cfg, SEED);
const wp = await wallet.createWalletAndMidnightProvider(walletCtx);
const zk = new NodeZkConfigProvider(zkPath);
const accountId = wp.getCoinPublicKey();
const providers = {
  privateStateProvider: levelPrivateStateProvider({
    privateStateStoreName: "did-binding-private-state",
    accountId,
    privateStoragePasswordProvider: () =>
      `${Buffer.from(accountId, "hex").toString("base64")}!`,
  }),
  publicDataProvider: indexerPublicDataProvider(
    cfg.indexer,
    cfg.indexerWS,
  ),
  zkConfigProvider: zk,
  proofProvider: httpClientProofProvider(cfg.proofServer, zk),
  walletProvider: wp,
  midnightProvider: wp,
} as any;

const t0 = Date.now();
const deployed = await wallet.withStatus(
  "Deploying DIDBinding (sealing attester commitment)",
  () =>
    deployContract(providers, {
      compiledContract: compiled,
      privateStateId: "didBindingPrivateState",
      initialPrivateState: { attesterSecretKey },
    }),
);
const deployMs = Date.now() - t0;
const address = deployed.deployTxData.public.contractAddress;
const deployTxId = deployed.deployTxData.public?.txId;

console.log(`\nDeployed DIDBinding at: ${address}`);
console.log(`deploy txId: ${deployTxId ?? "(not exposed)"}`);
console.log(`deploy proof+submit time: ${(deployMs / 1000).toFixed(1)}s`);

// Read back the sealed commitment as deploy evidence (does NOT reveal the secret).
const state = await providers.publicDataProvider.queryContractState(address);
const l = (DIDBinding as any).ledger(state.data);
console.log(
  `attesterCommitment (on-chain, sealed) = ${Buffer.from(
    l.attesterCommitment,
  ).toString("hex")}`,
);

console.log(`\nCONTRACT_ADDRESS=${address}\n`);
process.exit(0);
