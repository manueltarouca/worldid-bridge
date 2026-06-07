// SDK-heavy bootstrap for the RealMidnightClient. Mirrors the init() flow in
// reference/.../agent-backend.ts and deploy-preview.ts:
//   1. PreviewConfig endpoints (indexer / node / proof-server) from env
//   2. warm ONE wallet from SEED (reusing the proven helpers in the reference
//      api.ts — buildWalletAndWaitForFunds / createWalletAndMidnightProvider —
//      so the version-pinned wallet bootstrap is not duplicated or drifted)
//   3. assemble providers (private-state holds the attester secret)
//   4. findDeployedContract(CONTRACT_ADDRESS) with the DIDBinding witnesses
//   5. wrap it in RealMidnightClient
//
// EXCLUDED from the default tsconfig/typecheck — it imports the midnight-js SDK,
// which is only present in the live (smoke / start) path. Version coherence: the
// SDK is resolved through the workspace's single hoisted midnight-js 4.0.4
// install; do NOT float versions.
import path from "node:path";
import { Buffer } from "node:buffer";
import { fileURLToPath } from "node:url";

import { findDeployedContract } from "@midnight-ntwrk/midnight-js/contracts";
import { httpClientProofProvider } from "@midnight-ntwrk/midnight-js-http-client-proof-provider";
import { indexerPublicDataProvider } from "@midnight-ntwrk/midnight-js-indexer-public-data-provider";
import { NodeZkConfigProvider } from "@midnight-ntwrk/midnight-js-node-zk-config-provider";
import { levelPrivateStateProvider } from "@midnight-ntwrk/midnight-js-level-private-state-provider";
import { CompiledContract } from "@midnight-ntwrk/compact-js";

// The compiled DIDBinding contract + witnesses (from the sibling contract pkg).
import { DIDBinding, witnesses } from "@worldid-bridge/contract";

// Proven wallet bootstrap, now vendored into this package (no external borrow).
import * as wallet from "./midnight/wallet.js";
// PreviewConfig's constructor calls setNetworkId('preview') through the single
// hoisted @midnight-ntwrk/midnight-js-network-id copy that ALL consumers in this
// repo resolve — the wallet helpers (getNetworkId) and the midnight-js-contracts
// findDeployedContract / callTx alike. One setNetworkId therefore suffices.
import { PreviewConfig } from "./midnight/config.js";

import { RealMidnightClient } from "./real-midnight-client.js";
import { loadMidnightConfig } from "./config.js";
import type { MidnightClient } from "./types.js";

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const PSID = "didBindingPrivateState";
const hexToBytes = (s: string): Uint8Array =>
  Uint8Array.from(Buffer.from(s.replace(/^0x/i, ""), "hex"));

export async function buildRealMidnightClient(): Promise<MidnightClient> {
  const cfg = loadMidnightConfig();

  // Instantiating PreviewConfig sets the network id ('preview') on the single
  // hoisted network-id singleton observed by every consumer, and gives us the
  // Preview URIs. We override the individual endpoints with the bridge's config
  // so env overrides (INDEXER/NODE_RPC/PROOF_SERVER) still take effect.
  const previewConfig = new PreviewConfig();
  const walletConfig = {
    logDir: previewConfig.logDir,
    indexer: cfg.indexer,
    indexerWS: cfg.indexerWS,
    node: cfg.node,
    proofServer: cfg.proofServer,
  };

  // ZK assets live in the sibling contract package's managed dir.
  const zkPath = path.resolve(
    currentDir,
    "..",
    "..",
    "contract",
    "src",
    "managed",
    "did-binding",
  );
  const compiled = CompiledContract.make("did-binding", DIDBinding.Contract).pipe(
    CompiledContract.withWitnesses(witnesses),
    CompiledContract.withCompiledFileAssets(zkPath),
  );

  // 1-2. Warm the wallet (vendored helpers).
  const walletCtx = await wallet.buildWalletAndWaitForFunds(
    walletConfig,
    cfg.seed,
  );
  const walletProvider =
    await wallet.createWalletAndMidnightProvider(walletCtx);

  // 3. Providers; private state carries the attester's 32-byte secret.
  const zk = new NodeZkConfigProvider(zkPath);
  const accountId = walletProvider.getCoinPublicKey();
  const attesterSecretKey = hexToBytes(cfg.attesterSecretKeyHex);
  const providers = {
    privateStateProvider: levelPrivateStateProvider({
      privateStateStoreName: "did-binding-private-state",
      accountId,
      privateStoragePasswordProvider: () =>
        `${Buffer.from(accountId, "hex").toString("base64")}!`,
    }),
    publicDataProvider: indexerPublicDataProvider(cfg.indexer, cfg.indexerWS),
    zkConfigProvider: zk,
    proofProvider: httpClientProofProvider(cfg.proofServer, zk),
    walletProvider,
    midnightProvider: walletProvider,
  };
  providers.privateStateProvider.setContractAddress(cfg.contractAddress);

  // 4. Join the deployed contract.
  const contract = await findDeployedContract(providers, {
    contractAddress: cfg.contractAddress,
    compiledContract: compiled,
    privateStateId: PSID,
    initialPrivateState: { attesterSecretKey },
  });

  // 5. Adapter.
  return new RealMidnightClient({
    contract: contract as unknown as ConstructorParameters<
      typeof RealMidnightClient
    >[0]["contract"],
    publicDataProvider: providers.publicDataProvider,
    // Wrap so the LedgerReader's `unknown` input meets DIDBinding.ledger's
    // StateValue | ChargedState parameter (the queried state's .data is opaque).
    ledger: (data: unknown) => DIDBinding.ledger(data as Parameters<typeof DIDBinding.ledger>[0]),
    contractAddress: cfg.contractAddress,
  });
}
