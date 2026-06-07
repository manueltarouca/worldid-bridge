// Public entrypoint for the bridge package.
export { createHandler } from "./handler.js";
export { startServer } from "./server.js";
export { FakeMidnightClient } from "./fake-midnight-client.js";
export { RealMidnightClient } from "./real-midnight-client.js";
export { didToBytes64, hexToBytes32 } from "./encoding.js";
export { verifyWithWorld } from "./world.js";
export {
  loadBridgeConfig,
  loadMidnightConfig,
  loadEnvFile,
} from "./config.js";
export type { BridgeConfig, MidnightConfig } from "./config.js";
export type { MidnightClient, TxInfo } from "./types.js";
