// World ID v4 Verify API client.
//
// The bridge receives the FULL v4 IDKit result as `worldProof` and forwards it
// AS-IS to World's RP-scoped v4 verify endpoint — no field remapping. The v4
// verify body shape (produced by the IDKit widget) is:
//   {
//     protocol_version: "4.0",
//     nonce, action, environment,
//     responses: [{ identifier, signal_hash?, proof: [5 hex], nullifier,
//                   issuer_schema_id, expires_at_min }],
//     ...
//   }
//
// We override two fields for safety/consistency before forwarding:
//   - action       := configured WORLD_ACTION  (a client can't verify against
//                     the wrong action)
//   - environment  := configured WORLD_ENVIRONMENT ("staging" | "production")
//
// On HTTP 200 + a success response we extract `responses[0].nullifier` (the
// RP-scoped uniqueness nullifier, hex) for the on-chain bind. On any other
// outcome we surface World's `code`/`detail` so the handler passes them through
// with HTTP 400.
//
// Signal binding: the proof's `responses[0].signal_hash` should equal
// hashSignal(did). `hashSignal` IS exported by idkit-core, so we ENFORCE it
// (reject mismatches) when a signal_hash is present in the proof — this stops a
// client from swapping the bound DID after obtaining a proof for a different
// signal.

import { hashSignal } from "@worldcoin/idkit-core/hashing";

const USER_AGENT = "worldid-midnight-bridge/0.1";

export interface WorldVerifySuccess {
  ok: true;
  /** RP-scoped uniqueness nullifier (hex) from responses[0].nullifier. */
  nullifier: string;
}

export interface WorldVerifyFailure {
  ok: false;
  /** HTTP status from World (or 0 on transport error). */
  status: number;
  code?: string;
  detail?: string;
}

export type WorldVerifyResult = WorldVerifySuccess | WorldVerifyFailure;

/** Normalize a hex string for comparison: lowercase, no 0x prefix. */
function normHex(s: string): string {
  const t = s.startsWith("0x") || s.startsWith("0X") ? s.slice(2) : s;
  return t.toLowerCase();
}

/**
 * Call World's v4 verify endpoint. `worldProof` is the full v4 IDKit result,
 * forwarded as-is except `action` and `environment` are enforced. When
 * `expectedSignal` is provided, the proof's `responses[0].signal_hash` is
 * checked against hashSignal(expectedSignal) and a mismatch is rejected.
 * `fetchImpl` is injected so tests can stub it.
 */
export async function verifyWithWorld(args: {
  endpoint: string;
  action: string;
  environment: "staging" | "production";
  worldProof: Record<string, unknown>;
  expectedSignal?: string;
  /**
   * Allowed World ID credential identifiers (lower-cased). After a successful
   * verify, responses[0].identifier must be in this set or the proof is
   * rejected (HTTP 400, code "credential_not_allowed") BEFORE the nullifier is
   * extracted — so a non-Orb credential is never consumed/bound on-chain.
   */
  allowedIdentifiers: readonly string[];
  fetchImpl: typeof fetch;
}): Promise<WorldVerifyResult> {
  const {
    endpoint,
    action,
    environment,
    worldProof,
    expectedSignal,
    allowedIdentifiers,
    fetchImpl,
  } = args;

  // Forward the v4 result AS-IS, enforcing action + environment.
  const body = {
    ...worldProof,
    action, // enforced — overrides any client-supplied value
    environment, // enforced from WORLD_ENVIRONMENT (default "staging")
  };

  // Signal binding: enforce signal_hash === hashSignal(did) when present.
  // hashSignal is a confirmed export of idkit-core, so this is enforced (not a
  // warn-only TODO). We pull the value from the proof we're about to forward.
  if (expectedSignal !== undefined) {
    const responses = (worldProof as { responses?: unknown }).responses;
    const first =
      Array.isArray(responses) && responses.length > 0
        ? (responses[0] as { signal_hash?: unknown })
        : undefined;
    const signalHash = first?.signal_hash;
    if (typeof signalHash === "string" && signalHash.length > 0) {
      const expected = hashSignal(expectedSignal);
      if (normHex(signalHash) !== normHex(expected)) {
        return {
          ok: false,
          status: 400,
          code: "signal_mismatch",
          detail:
            "proof signal_hash does not bind the supplied DID (possible DID swap)",
        };
      }
    }
    // If signal_hash is absent we cannot bind; the verify endpoint itself binds
    // the signal, so we let it through (the proof was requested with a signal).
  }

  let res: Response;
  try {
    res = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": USER_AGENT,
      },
      body: JSON.stringify(body),
    });
  } catch (e) {
    return { ok: false, status: 0, detail: (e as Error).message };
  }

  let json: any;
  try {
    json = await res.json();
  } catch {
    json = undefined;
  }

  // Success: World accepted the proof. Extract the uniqueness nullifier from
  // the proof's first response (what we bind on-chain).
  const success =
    res.status === 200 && (json === undefined || json.success !== false);
  if (success) {
    const responses = (worldProof as { responses?: unknown }).responses;
    const first =
      Array.isArray(responses) && responses.length > 0
        ? (responses[0] as { nullifier?: unknown; identifier?: unknown })
        : undefined;

    // Credential gate: enforce that the proof's credential type is allowed
    // (Orb-only by default). This MUST run before extracting/binding the
    // nullifier so a disallowed credential is never consumed on-chain. World's
    // uniqueness sets are independent per credential type, so without this a
    // single human could bind multiple DIDs by switching credential.
    const identifierRaw = first?.identifier;
    const identifier =
      typeof identifierRaw === "string" ? identifierRaw.toLowerCase() : "";
    if (!allowedIdentifiers.includes(identifier)) {
      const shown = identifierRaw === undefined ? "<missing>" : String(identifierRaw);
      return {
        ok: false,
        status: 400,
        code: "credential_not_allowed",
        detail: `World ID credential '${shown}' not accepted; require one of: ${allowedIdentifiers.join(
          ", ",
        )}`,
      };
    }

    const nullifier = first?.nullifier;
    if (typeof nullifier !== "string" || nullifier.length === 0) {
      return {
        ok: false,
        status: res.status,
        code: "missing_nullifier",
        detail: "verify succeeded but responses[0].nullifier is missing",
      };
    }
    return { ok: true, nullifier };
  }

  return {
    ok: false,
    status: res.status,
    code: json?.code,
    detail: json?.detail,
  };
}
