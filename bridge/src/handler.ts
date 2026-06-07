// The bridge's HTTP request handler, built with Node's built-in http types and
// global fetch (both injectable for tests). No express, no new runtime deps.
//
// Routes:
//   POST /bind-did   { did, worldProof } -> verify with World, then bindDid
//   GET  /is-bound?did=...               -> isBound
//   GET  /rp-context?action=bind-did     -> mint a signed v4 rp_context object
//   GET  /healthz                        -> { ok, rpStatusEndpoint }
//
// Status code contract:
//   200  success
//   400  bad input, OR World verify failure (passes through World code/detail)
//   409  contract rejected: nullifier already used / DID already bound
//   502  server-side invariant broken (e.g. World returned a non-32-byte nullifier)
//   500  unexpected error
import type { IncomingMessage, ServerResponse } from "node:http";
import type { BridgeConfig } from "./config.js";
import type { MidnightClient } from "./types.js";
import { didToBytes64, hexToBytes32 } from "./encoding.js";
import { verifyWithWorld } from "./world.js";
import { mintRpContext } from "./rp-context.js";

export interface HandlerDeps {
  config: BridgeConfig;
  fetchImpl: typeof fetch;
  midnight: MidnightClient;
}

export type RequestHandler = (
  req: IncomingMessage,
  res: ServerResponse,
) => Promise<void>;

const MAX_DID_BYTES = 64;

const sendJson = (res: ServerResponse, code: number, body: unknown): void => {
  res.writeHead(code, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
};

const readBody = (req: IncomingMessage): Promise<string> =>
  new Promise((resolve, reject) => {
    let data = "";
    req.on("data", (chunk: Buffer | string) => {
      data += chunk.toString();
    });
    req.on("end", () => resolve(data));
    req.on("error", reject);
  });

/** True when a thrown contract error is a 409-class rejection. */
const isConflict = (msg: string): boolean =>
  /nullifier already used/i.test(msg) || /DID already bound/i.test(msg);

export function createHandler(deps: HandlerDeps): RequestHandler {
  const { config, fetchImpl, midnight } = deps;

  return async (req, res) => {
    try {
      const rawUrl = req.url ?? "/";
      const url = new URL(rawUrl, "http://localhost");
      const pathname = url.pathname;

      // --- GET /healthz -----------------------------------------------------
      if (req.method === "GET" && pathname === "/healthz") {
        return sendJson(res, 200, {
          ok: true,
          rpStatusEndpoint: config.worldRpStatusEndpoint,
        });
      }

      // --- GET /is-bound?did=... -------------------------------------------
      if (req.method === "GET" && pathname === "/is-bound") {
        const did = url.searchParams.get("did");
        if (!did) {
          return sendJson(res, 400, { error: "missing did query parameter" });
        }
        let didBytes: Uint8Array;
        try {
          didBytes = didToBytes64(did);
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message });
        }
        const bound = await midnight.isBound(didBytes);
        return sendJson(res, 200, { did, bound });
      }

      // --- GET /rp-context?action=bind-did ---------------------------------
      // Mint a signed rp_context for the v4 widget. The action is signed into
      // the context; we enforce the configured WORLD_ACTION (ignore/override
      // any client-supplied action that does not match).
      if (req.method === "GET" && pathname === "/rp-context") {
        const requested = url.searchParams.get("action");
        if (requested && requested !== config.worldAction) {
          return sendJson(res, 400, {
            error: `action must be "${config.worldAction}"`,
          });
        }
        try {
          const rpContext = mintRpContext({
            rpId: config.worldRpId,
            action: config.worldAction,
            signingKeyHex: config.worldSignerPrivateKey,
          });
          return sendJson(res, 200, rpContext);
        } catch (e) {
          // Do not leak the signing key; surface a generic signer error.
          return sendJson(res, 500, {
            error: "failed to mint rp_context",
            detail: (e as Error).message,
          });
        }
      }

      // --- POST /bind-did ---------------------------------------------------
      if (req.method === "POST" && pathname === "/bind-did") {
        let parsed: any;
        try {
          const raw = await readBody(req);
          parsed = raw ? JSON.parse(raw) : {};
        } catch {
          return sendJson(res, 400, { error: "invalid JSON body" });
        }

        const did = parsed?.did;
        const worldProof = parsed?.worldProof;

        // 1. Validate input.
        if (typeof did !== "string" || did.length === 0) {
          return sendJson(res, 400, { error: "did must be a non-empty string" });
        }
        let didBytes: Uint8Array;
        try {
          didBytes = didToBytes64(did);
        } catch (e) {
          return sendJson(res, 400, { error: (e as Error).message });
        }
        if (didBytes.length > MAX_DID_BYTES) {
          return sendJson(res, 400, { error: "did too long" });
        }
        if (worldProof === undefined || worldProof === null || typeof worldProof !== "object") {
          return sendJson(res, 400, { error: "worldProof is required" });
        }

        // 2. Verify with World (action + environment enforced, signal bound).
        const world = await verifyWithWorld({
          endpoint: config.worldVerifyEndpoint,
          action: config.worldAction,
          environment: config.worldEnvironment,
          worldProof: worldProof as Record<string, unknown>,
          expectedSignal: did, // enforce signal_hash === hashSignal(did)
          allowedIdentifiers: config.worldAllowedIdentifiers, // Orb-only by default
          fetchImpl,
        });
        if (!world.ok) {
          return sendJson(res, 400, {
            ok: false,
            code: world.code,
            detail: world.detail,
          });
        }

        // 3. Encode the nullifier (server-side invariant: must be 32 bytes).
        let nullifierBytes: Uint8Array;
        try {
          nullifierBytes = hexToBytes32(world.nullifier);
        } catch (e) {
          return sendJson(res, 502, {
            error: "World returned an invalid nullifier",
            detail: (e as Error).message,
          });
        }

        // 4. Call the contract.
        try {
          const txInfo = await midnight.bindDid(didBytes, nullifierBytes);
          return sendJson(res, 200, { ok: true, did, txInfo });
        } catch (e) {
          const msg = (e as Error).message;
          if (isConflict(msg)) {
            return sendJson(res, 409, { ok: false, error: msg });
          }
          throw e;
        }
      }

      return sendJson(res, 404, { error: "not found" });
    } catch (e) {
      return sendJson(res, 500, { error: (e as Error).message });
    }
  };
}
