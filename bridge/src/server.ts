// HTTP server entrypoint. Uses Node's built-in http and global fetch — no
// express, no new runtime deps (matches counter-cli/src/server.ts and
// agent-backend.ts).
//
// `startServer` is exported and dependency-injected so it can be driven with a
// FakeMidnightClient in tests or a RealMidnightClient in production. When this
// file is run directly (npm start / smoke), it dynamically imports
// ./real-bootstrap.js — which pulls in the midnight-js SDK and warms a wallet —
// so the default `tsc` typecheck path stays free of the heavy SDK deps.
import http from "node:http";
import { createHandler } from "./handler.js";
import { loadBridgeConfig, type BridgeConfig } from "./config.js";
import type { MidnightClient } from "./types.js";

export interface StartServerDeps {
  config: BridgeConfig;
  midnight: MidnightClient;
  fetchImpl?: typeof fetch;
}

export function startServer(deps: StartServerDeps): http.Server {
  const handler = createHandler({
    config: deps.config,
    fetchImpl: deps.fetchImpl ?? fetch,
    midnight: deps.midnight,
  });
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  server.listen(deps.config.port, () => {
    console.log(`bridge listening on http://localhost:${deps.config.port}`);
    console.log(`  POST /bind-did   GET /is-bound?did=...   GET /healthz`);
  });
  return server;
}

// Run directly: build the RealMidnightClient via the (SDK-heavy) bootstrap and
// start the server. The dynamic import keeps the SDK out of the typecheck path.
const isMain =
  import.meta.url === `file://${process.argv[1]}` ||
  process.argv[1]?.endsWith("server.ts") === true;

if (isMain) {
  const config = loadBridgeConfig();
  // Computed specifier so the default `tsc` typecheck does not pull in the
  // SDK-heavy real-bootstrap module (it lives outside the CI/test dep path).
  const bootstrapModule = "./real-bootstrap.js";
  const mod: { buildRealMidnightClient: () => Promise<MidnightClient> } =
    await import(bootstrapModule);
  const midnight = await mod.buildRealMidnightClient();
  startServer({ config, midnight });
}
