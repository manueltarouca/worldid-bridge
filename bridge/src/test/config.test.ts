import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { loadBridgeConfig } from "../config.js";

// Minimal required env so loadBridgeConfig() does not throw on unrelated vars.
const BASE_ENV: Record<string, string> = {
  WORLD_VERIFY_ENDPOINT: "https://world.example/api/v4/verify/rp_test",
  WORLD_RP_STATUS_ENDPOINT: "https://world.example/api/v4/rp-status",
  WORLD_RP_ID: "rp_test",
  WORLD_SIGNER_PRIVATE_KEY: "0x" + "11".repeat(32),
};

describe("loadBridgeConfig WORLD_ALLOWED_IDENTIFIERS", () => {
  let saved: NodeJS.ProcessEnv;
  beforeEach(() => {
    saved = { ...process.env };
    // Clear the vars we touch, then set the base required ones.
    delete process.env.WORLD_ALLOWED_IDENTIFIERS;
    delete process.env.WORLD_ENVIRONMENT;
    delete process.env.WORLD_ACTION;
    for (const [k, v] of Object.entries(BASE_ENV)) process.env[k] = v;
  });
  afterEach(() => {
    process.env = saved;
  });

  it("defaults to ['orb'] when unset", () => {
    const cfg = loadBridgeConfig();
    expect(cfg.worldAllowedIdentifiers).toEqual(["orb"]);
  });

  it("parses a comma-separated list, trimming and lower-casing", () => {
    process.env.WORLD_ALLOWED_IDENTIFIERS = " Orb , Secure_Document ";
    const cfg = loadBridgeConfig();
    expect(cfg.worldAllowedIdentifiers).toEqual(["orb", "secure_document"]);
  });

  it("drops empty entries", () => {
    process.env.WORLD_ALLOWED_IDENTIFIERS = "orb,,";
    const cfg = loadBridgeConfig();
    expect(cfg.worldAllowedIdentifiers).toEqual(["orb"]);
  });

  it("throws if the list resolves to empty", () => {
    process.env.WORLD_ALLOWED_IDENTIFIERS = " , ";
    expect(() => loadBridgeConfig()).toThrow(/at least one identifier/);
  });
});
