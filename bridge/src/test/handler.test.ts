import { describe, it, expect, beforeEach, vi } from "vitest";
import { hashSignal } from "@worldcoin/idkit-core/hashing";
import { createHandler } from "../handler.js";
import { FakeMidnightClient } from "../fake-midnight-client.js";
import type { BridgeConfig } from "../config.js";
import { didToBytes64, hexToBytes32 } from "../encoding.js";

// --- Test fixtures ----------------------------------------------------------

// Throwaway signer key for tests — NOT the real RP key.
const TEST_SIGNER_KEY = "0x" + "11".repeat(32);

const config: BridgeConfig = {
  worldVerifyEndpoint: "https://world.example/api/v4/verify/rp_test",
  worldAction: "bind-did",
  worldRpStatusEndpoint: "https://world.example/api/v4/rp-status",
  worldRpId: "rp_test",
  worldEnvironment: "staging",
  worldSignerPrivateKey: TEST_SIGNER_KEY,
  worldAllowedIdentifiers: ["orb"], // Orb-only (default)
  port: 8790,
};

const NULLIFIER_HEX = "ab".repeat(32); // valid 32-byte hex

/**
 * Build a representative full v4 IDKit result. The nullifier and signal_hash
 * live INSIDE responses[0] (v4 shape); the bridge forwards this body as-is. The
 * signal_hash is bound to `did` so the bridge's signal-binding check passes.
 */
function makeWorldProof(opts: {
  did: string;
  nullifier?: string;
  signalHash?: string; // override to force a mismatch
  action?: string;
  identifier?: string; // credential type; default "orb" (Orb-level)
}) {
  const signal_hash =
    opts.signalHash !== undefined ? opts.signalHash : hashSignal(opts.did);
  return {
    protocol_version: "4.0",
    nonce: "n0",
    action: opts.action ?? "SOMETHING-ELSE", // must be overridden to config.worldAction
    environment: "production", // must be overridden to staging
    user_presence_completed: false,
    responses: [
      {
        identifier: opts.identifier ?? "orb",
        issuer_schema_id: 1,
        nullifier: opts.nullifier ?? "0x" + NULLIFIER_HEX,
        expires_at_min: 0,
        proof: ["1", "2", "3", "4", "5"],
        signal_hash,
      },
    ],
  };
}

/** Build a fetch stub that records calls and returns a canned World response. */
function makeFetch(response: {
  status: number;
  body: unknown;
}): { fn: typeof fetch; calls: Array<{ url: string; init: RequestInit }> } {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fn = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return {
      status: response.status,
      ok: response.status >= 200 && response.status < 300,
      json: async () => response.body,
      text: async () => JSON.stringify(response.body),
    } as Response;
  }) as unknown as typeof fetch;
  return { fn, calls };
}

/** Minimal mock of a Node http req/res pair, capturing the JSON response. */
function invoke(
  handler: ReturnType<typeof createHandler>,
  method: string,
  url: string,
  body?: unknown,
): Promise<{ status: number; json: any }> {
  return new Promise((resolve) => {
    const listeners: Record<string, (chunk?: any) => void> = {};
    const req: any = {
      method,
      url,
      headers: { "content-type": "application/json" },
      on(event: string, cb: (chunk?: any) => void) {
        listeners[event] = cb;
        return req;
      },
    };
    let statusCode = 0;
    let payload = "";
    const res: any = {
      writeHead(code: number) {
        statusCode = code;
        return res;
      },
      end(chunk?: string) {
        if (chunk) payload += chunk;
        resolve({
          status: statusCode,
          json: payload ? JSON.parse(payload) : undefined,
        });
      },
    };
    // Drive the handler, then feed the body.
    void handler(req, res);
    queueMicrotask(() => {
      if (body !== undefined && listeners["data"]) {
        listeners["data"](Buffer.from(JSON.stringify(body)));
      }
      if (listeners["end"]) listeners["end"]();
    });
  });
}

describe("POST /bind-did", () => {
  let mid: FakeMidnightClient;
  beforeEach(() => {
    mid = new FakeMidnightClient();
  });

  it("happy path: forwards the v4 body unchanged (env injected) → extracts responses[0].nullifier → bindDid with 64-byte did + 32-byte nullifier → 200 ok", async () => {
    const bindSpy = vi.spyOn(mid, "bindDid");
    const { fn, calls } = makeFetch({
      status: 200,
      body: { success: true },
    });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const worldProof = makeWorldProof({ did: "did:midnight:abc" });
    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:abc",
      worldProof,
    });

    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.did).toBe("did:midnight:abc");
    expect(res.json.txInfo).toBeDefined();

    // The v4 body is forwarded as-is, with action + environment enforced.
    const sentBody = JSON.parse(String(calls[0].init.body));
    expect(sentBody.action).toBe("bind-did");
    expect(sentBody.environment).toBe("staging");
    expect(sentBody.protocol_version).toBe("4.0");
    expect(sentBody.responses).toEqual(worldProof.responses); // unchanged
    expect(sentBody.nonce).toBe("n0");

    // bindDid was called with the correctly encoded arguments.
    expect(bindSpy).toHaveBeenCalledTimes(1);
    const [didArg, nulArg] = bindSpy.mock.calls[0];
    expect(Array.from(didArg)).toEqual(Array.from(didToBytes64("did:midnight:abc")));
    expect(Array.from(nulArg)).toEqual(Array.from(hexToBytes32(NULLIFIER_HEX)));
  });

  it.each(["device", "document", "secure_document"])(
    "World verify succeeds but credential is %s → 400 credential_not_allowed, bindDid NOT called, nullifier NOT consumed",
    async (identifier) => {
      const bindSpy = vi.spyOn(mid, "bindDid");
      const isBoundSpy = vi.spyOn(mid, "isBound");
      const { fn, calls } = makeFetch({ status: 200, body: { success: true } });
      const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

      const res = await invoke(handler, "POST", "/bind-did", {
        did: "did:midnight:abc",
        worldProof: makeWorldProof({ did: "did:midnight:abc", identifier }),
      });

      expect(res.status).toBe(400);
      expect(res.json.ok).toBe(false);
      expect(res.json.code).toBe("credential_not_allowed");
      expect(res.json.detail).toContain(`'${identifier}'`);
      expect(res.json.detail).toContain("orb");
      // World was still called (verify succeeded), but nothing was bound and
      // the nullifier was never consumed (bindDid records nullifiers).
      expect(calls).toHaveLength(1);
      expect(bindSpy).not.toHaveBeenCalled();

      // Confirm the nullifier was NOT consumed: an Orb proof reusing the same
      // (default) nullifier afterwards still binds successfully.
      isBoundSpy.mockClear();
      const ok = await invoke(handler, "POST", "/bind-did", {
        did: "did:midnight:abc",
        worldProof: makeWorldProof({ did: "did:midnight:abc" }), // orb, same nullifier
      });
      expect(ok.status).toBe(200);
    },
  );

  it("WORLD_ALLOWED_IDENTIFIERS override accepts a secure_document proof", async () => {
    const overrideConfig: BridgeConfig = {
      ...config,
      worldAllowedIdentifiers: ["orb", "secure_document"],
    };
    const bindSpy = vi.spyOn(mid, "bindDid");
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({
      config: overrideConfig,
      fetchImpl: fn,
      midnight: mid,
    });

    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:sd",
      worldProof: makeWorldProof({
        did: "did:midnight:sd",
        identifier: "secure_document",
      }),
    });

    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(bindSpy).toHaveBeenCalledTimes(1);
  });

  it("credential identifier compare is case-insensitive (ORB accepted)", async () => {
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });
    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:upper",
      worldProof: makeWorldProof({ did: "did:midnight:upper", identifier: "ORB" }),
    });
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
  });

  it("World 400 failure → 400 passthrough of code/detail, bindDid NOT called", async () => {
    const bindSpy = vi.spyOn(mid, "bindDid");
    const { fn } = makeFetch({
      status: 400,
      body: {
        success: false,
        code: "all_verifications_failed",
        detail: "nope",
      },
    });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:abc",
      worldProof: makeWorldProof({ did: "did:midnight:abc" }),
    });

    expect(res.status).toBe(400);
    expect(res.json.code).toBe("all_verifications_failed");
    expect(res.json.detail).toBe("nope");
    expect(bindSpy).not.toHaveBeenCalled();
  });

  it("reused nullifier → contract throws 'nullifier already used' → 409", async () => {
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const first = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:alice",
      worldProof: makeWorldProof({ did: "did:midnight:alice" }),
    });
    expect(first.status).toBe(200);

    // Same nullifier (default), different DID → contract rejects with 409.
    const second = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:bob",
      worldProof: makeWorldProof({ did: "did:midnight:bob" }),
    });
    expect(second.status).toBe(409);
    expect(String(second.json.error)).toMatch(/nullifier already used/);
  });

  it("DID already bound → contract throws 'DID already bound' → 409", async () => {
    // Each request carries a distinct nullifier so only the DID-collision triggers.
    const handler = createHandler({
      config,
      fetchImpl: makeFetch({ status: 200, body: { success: true } }).fn,
      midnight: mid,
    });

    const first = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:dup",
      worldProof: makeWorldProof({
        did: "did:midnight:dup",
        nullifier: "0x" + "01".repeat(32),
      }),
    });
    expect(first.status).toBe(200);

    const second = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:dup",
      worldProof: makeWorldProof({
        did: "did:midnight:dup",
        nullifier: "0x" + "02".repeat(32),
      }),
    });
    expect(second.status).toBe(409);
    expect(String(second.json.error)).toMatch(/DID already bound/);
  });

  it("enforces action = WORLD_ACTION and environment = staging in the body sent to World", async () => {
    const { fn, calls } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    await invoke(handler, "POST", "/bind-did", {
      did: "did:x",
      worldProof: makeWorldProof({ did: "did:x" }),
    });

    expect(calls).toHaveLength(1);
    const sentBody = JSON.parse(String(calls[0].init.body));
    expect(sentBody.action).toBe("bind-did");
    expect(sentBody.environment).toBe("staging");
    // Required headers present.
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers["Content-Type"]).toBe("application/json");
    expect(headers["User-Agent"]).toBeTruthy();
  });

  it("signal_hash mismatch → 400 signal_mismatch, World API NOT called", async () => {
    const { fn, calls } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    // Proof's signal_hash binds a DIFFERENT did than the one being bound.
    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:victim",
      worldProof: makeWorldProof({
        did: "did:midnight:victim",
        signalHash: hashSignal("did:midnight:attacker"),
      }),
    });

    expect(res.status).toBe(400);
    expect(res.json.code).toBe("signal_mismatch");
    expect(calls).toHaveLength(0); // rejected before hitting World
  });

  it("missing did → 400 and World API NOT called", async () => {
    const { fn, calls } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const res = await invoke(handler, "POST", "/bind-did", {
      worldProof: makeWorldProof({ did: "did:x" }),
    });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("nullifier not 32 bytes from World → 502 (server-side invariant)", async () => {
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:abc",
      worldProof: makeWorldProof({
        did: "did:midnight:abc",
        nullifier: "ab".repeat(16), // 16 bytes
      }),
    });
    expect(res.status).toBe(502);
  });

  it("missing worldProof → 400", async () => {
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });
    const res = await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:abc",
    });
    expect(res.status).toBe(400);
  });
});

describe("GET /rp-context", () => {
  it("returns a well-formed signed rp_context object", async () => {
    const mid = new FakeMidnightClient();
    const { fn } = makeFetch({ status: 200, body: {} });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const res = await invoke(handler, "GET", "/rp-context?action=bind-did");
    expect(res.status).toBe(200);
    const ctx = res.json;
    // Exact field names the widget's RpContext type expects.
    expect(ctx.rp_id).toBe("rp_test");
    expect(typeof ctx.nonce).toBe("string");
    expect(ctx.nonce).toMatch(/^0x[0-9a-fA-F]{64}$/); // 32-byte hex nonce
    expect(typeof ctx.created_at).toBe("number");
    expect(typeof ctx.expires_at).toBe("number");
    expect(ctx.expires_at).toBeGreaterThan(ctx.created_at);
    expect(typeof ctx.signature).toBe("string");
    expect(ctx.signature).toMatch(/^0x[0-9a-fA-F]{130}$/); // 65-byte ECDSA sig
  });

  it("rejects a mismatched action with 400", async () => {
    const mid = new FakeMidnightClient();
    const { fn } = makeFetch({ status: 200, body: {} });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const res = await invoke(handler, "GET", "/rp-context?action=wrong-action");
    expect(res.status).toBe(400);
  });
});

describe("GET /is-bound", () => {
  it("returns bound:true for a bound DID and bound:false otherwise", async () => {
    const mid = new FakeMidnightClient();
    const { fn } = makeFetch({ status: 200, body: { success: true } });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });

    const before = await invoke(handler, "GET", "/is-bound?did=did:midnight:abc");
    expect(before.status).toBe(200);
    expect(before.json.did).toBe("did:midnight:abc");
    expect(before.json.bound).toBe(false);

    await invoke(handler, "POST", "/bind-did", {
      did: "did:midnight:abc",
      worldProof: makeWorldProof({ did: "did:midnight:abc" }),
    });

    const after = await invoke(handler, "GET", "/is-bound?did=did:midnight:abc");
    expect(after.status).toBe(200);
    expect(after.json.bound).toBe(true);
  });

  it("missing did query param → 400", async () => {
    const mid = new FakeMidnightClient();
    const { fn } = makeFetch({ status: 200, body: {} });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });
    const res = await invoke(handler, "GET", "/is-bound");
    expect(res.status).toBe(400);
  });
});

describe("GET /healthz", () => {
  it("returns ok plus the configured RP status endpoint", async () => {
    const mid = new FakeMidnightClient();
    const { fn } = makeFetch({ status: 200, body: {} });
    const handler = createHandler({ config, fetchImpl: fn, midnight: mid });
    const res = await invoke(handler, "GET", "/healthz");
    expect(res.status).toBe(200);
    expect(res.json.ok).toBe(true);
    expect(res.json.rpStatusEndpoint).toBe(config.worldRpStatusEndpoint);
  });
});
