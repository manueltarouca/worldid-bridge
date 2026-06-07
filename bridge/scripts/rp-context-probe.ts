// Throwaway live probe: starts the real HTTP server with the REAL .env-loaded
// signer config, but a FakeMidnightClient (the /rp-context route never touches
// Midnight). Lets us curl /rp-context to confirm the real RP signer works,
// without the SDK-heavy real-bootstrap. NEVER logs the signing key.
//
// Run: npm run rp-context-probe -w @worldid-bridge/bridge
import { startServer } from "../src/server.js";
import { loadBridgeConfig } from "../src/config.js";
import { FakeMidnightClient } from "../src/fake-midnight-client.js";

const config = loadBridgeConfig();
startServer({ config, midnight: new FakeMidnightClient() });
