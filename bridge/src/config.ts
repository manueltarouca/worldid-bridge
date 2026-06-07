// Bridge configuration, loaded from environment variables.
//
// No dotenv dependency: either run with `node --env-file=../.env ...` (the npm
// `start` script does this), or call loadEnvFile() below to parse a KEY=VALUE
// file manually. NEVER log secret values.

import { readFileSync } from "node:fs";

/** Public, non-secret bridge config used by the request handler. */
export interface BridgeConfig {
  readonly worldVerifyEndpoint: string;
  readonly worldAction: string;
  /**
   * Allowed World ID credential identifiers (lower-cased), compared against
   * responses[0].identifier. Defaults to ["orb"] — Orb-only — to close the
   * multi-DID loophole (uniqueness sets are independent across credential
   * types, so a weaker credential would let one human bind multiple DIDs).
   */
  readonly worldAllowedIdentifiers: readonly string[];
  readonly worldRpStatusEndpoint: string;
  /** RP id (e.g. "rp_f47fbf0041c2b3fe") embedded in the minted rp_context. */
  readonly worldRpId: string;
  /** "staging" (simulator) or "production" (real Orb). Injected into the verify body. */
  readonly worldEnvironment: "staging" | "production";
  /**
   * Secret: the RP's 0x-prefixed ECDSA signing key, used to mint rp_context
   * server-side via idkit-server `signRequest`. NEVER log this value.
   */
  readonly worldSignerPrivateKey: string;
  readonly port: number;
}

/** Extra config the RealMidnightClient needs (SDK / on-chain). Holds secrets. */
export interface MidnightConfig {
  readonly attesterSecretKeyHex: string;
  readonly contractAddress: string;
  readonly seed: string;
  readonly indexer: string;
  readonly indexerWS: string;
  readonly node: string;
  readonly proofServer: string;
}

const DEFAULT_PORT = 8790;

function required(name: string): string {
  const v = process.env[name];
  if (v === undefined || v === "") {
    throw new Error(`missing required env var ${name}`);
  }
  return v;
}

/**
 * Minimal KEY=VALUE .env parser (no external dep). Lines starting with # and
 * blank lines are ignored; surrounding single/double quotes are stripped. Only
 * sets keys not already present in process.env. Returns silently if the file
 * does not exist.
 */
export function loadEnvFile(path: string): void {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return;
  }
  for (const line of raw.split("\n")) {
    const trimmed = line.trim();
    if (trimmed === "" || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (process.env[key] === undefined) process.env[key] = value;
  }
}

/** Read the public bridge config from process.env. */
export function loadBridgeConfig(): BridgeConfig {
  const env = process.env.WORLD_ENVIRONMENT ?? "staging";
  if (env !== "staging" && env !== "production") {
    throw new Error(
      `WORLD_ENVIRONMENT must be "staging" or "production" (got "${env}")`,
    );
  }
  // WORLD_ALLOWED_IDENTIFIERS: comma-separated, lower-cased, default "orb".
  const allowedRaw = process.env.WORLD_ALLOWED_IDENTIFIERS ?? "orb";
  const worldAllowedIdentifiers = allowedRaw
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length > 0);
  if (worldAllowedIdentifiers.length === 0) {
    throw new Error("WORLD_ALLOWED_IDENTIFIERS must list at least one identifier");
  }

  return {
    worldVerifyEndpoint: required("WORLD_VERIFY_ENDPOINT"),
    worldAction: process.env.WORLD_ACTION ?? "bind-did",
    worldAllowedIdentifiers,
    worldRpStatusEndpoint: required("WORLD_RP_STATUS_ENDPOINT"),
    worldRpId: required("WORLD_RP_ID"),
    worldEnvironment: env,
    worldSignerPrivateKey: required("WORLD_SIGNER_PRIVATE_KEY"),
    port: Number(process.env.PORT ?? DEFAULT_PORT),
  };
}

/** Read the on-chain / SDK config from process.env (used by RealMidnightClient). */
export function loadMidnightConfig(): MidnightConfig {
  return {
    attesterSecretKeyHex: required("ATTESTER_SECRET_KEY_HEX"),
    contractAddress: required("CONTRACT_ADDRESS"),
    seed: required("SEED"),
    // Default to the Preview endpoints used in agent-backend.ts / config.ts.
    indexer:
      process.env.INDEXER ??
      "https://indexer.preview.midnight.network/api/v3/graphql",
    indexerWS:
      process.env.INDEXER_WS ??
      "wss://indexer.preview.midnight.network/api/v3/graphql/ws",
    node: process.env.NODE_RPC ?? "https://rpc.preview.midnight.network",
    proofServer: process.env.PROOF_SERVER ?? "http://127.0.0.1:6300",
  };
}
