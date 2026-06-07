// Single source of truth for World ID v4 / bridge wiring.
//
// The v4 IDKitRequestWidget needs: app_id, action, environment, an RP-signed
// `rp_context` (fetched from the bridge — the RP signing key is server-side),
// and a `preset` (we use orbLegacy({ signal: did }) so the DID drives the
// signal). Everything tunable lives here, driven by Vite `import.meta.env.VITE_*`.

import type { RpContext } from "@worldcoin/idkit";

/** Narrow the env string to a valid World ID environment. */
function asEnvironment(raw: string | undefined): "staging" | "production" {
  return raw === "production" ? "production" : "staging";
}

export interface IDKitConfig {
  /** World ID app id (client-public). */
  readonly appId: `app_${string}`;
  /** World ID action slug configured in the Developer Portal. */
  readonly action: string;
  /** "staging" for the World simulator, "production" for the real Orb. */
  readonly environment: "staging" | "production";
}

/** Base URL the app uses to reach the bridge backend.
 *
 * Empty `VITE_BRIDGE_URL` => use the Vite dev proxy mount at `/bridge`
 * (configured in vite.config.ts), which avoids CORS. A full origin
 * (e.g. http://localhost:8790) bypasses the proxy and calls the bridge directly.
 */
export const bridgeBaseUrl: string = (() => {
  const raw = import.meta.env.VITE_BRIDGE_URL?.trim();
  return raw && raw.length > 0 ? raw.replace(/\/+$/, "") : "/bridge";
})();

export const idkitConfig: IDKitConfig = {
  appId: (import.meta.env.VITE_WORLD_APP_ID ?? "app_staging") as `app_${string}`,
  action: import.meta.env.VITE_WORLD_ACTION ?? "bind-did",
  environment: asEnvironment(import.meta.env.VITE_WORLD_ENVIRONMENT),
};

/** A sensible default DID for the test harness; the user can edit it. */
export const DEFAULT_DID = "did:midnight:web-test-1";

/**
 * Fetch a freshly-minted, RP-signed rp_context from the bridge. The bridge
 * signs it with the secret RP key server-side and returns the exact shape the
 * widget's `rp_context` prop expects:
 *   { rp_id, nonce, created_at, expires_at, signature }
 */
export async function fetchRpContext(): Promise<RpContext> {
  const res = await fetch(
    `${bridgeBaseUrl}/rp-context?action=${encodeURIComponent(idkitConfig.action)}`,
  );
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(
      body?.error ?? `failed to fetch rp_context (HTTP ${res.status})`,
    );
  }
  return (await res.json()) as RpContext;
}
