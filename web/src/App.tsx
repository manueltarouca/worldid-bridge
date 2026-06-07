import { useCallback, useEffect, useRef, useState } from "react";
import {
  useIDKitRequest,
  orbLegacy,
  type IDKitResult,
  type RpContext,
} from "@worldcoin/idkit";
import {
  bridgeBaseUrl,
  DEFAULT_DID,
  fetchRpContext,
  idkitConfig,
} from "./idkit-config.ts";

// ---------------------------------------------------------------------------
// World ID 4.0 managed-RP staging flow.
//
//   1. Fetch a signed rp_context from the bridge (GET /rp-context). The RP
//      signing key lives server-side; the browser never sees it.
//   2. Drive IDKit's v4 request via the useIDKitRequest hook with
//      preset = orbLegacy({ signal: did }) — the DID input is the signal.
//   3. On success, POST the FULL IDKit result verbatim as `worldProof` to the
//      bridge's /bind-did. The bridge forwards it as-is to World's v4 verify
//      endpoint (environment=staging enforced), then binds on Midnight.
//
// Bridge response shapes (mirrors bridge/src/handler.ts):
//   POST /bind-did  200 -> { ok: true,  did, txInfo: { txId, blockHeight?, contractAddress? } }
//                   409 -> { ok: false, error }
//                   400 -> { ok: false, code, detail }  (World verify failure)
//                       or { error }                    (bad input)
//   GET  /is-bound  200 -> { did, bound }
// ---------------------------------------------------------------------------

interface TxInfo {
  txId: string | null;
  blockHeight?: number | null;
  contractAddress?: string | null;
}

type BindStatus =
  | { kind: "idle" }
  | { kind: "loading-context" }
  | { kind: "verifying" }
  | { kind: "submitting" }
  | { kind: "bound"; did: string; txInfo: TxInfo }
  | { kind: "conflict"; message: string }
  | { kind: "verify-error"; code?: string; detail?: string }
  | { kind: "error"; message: string };

type CheckStatus =
  | { kind: "idle" }
  | { kind: "checking" }
  | { kind: "result"; did: string; bound: boolean }
  | { kind: "error"; message: string };

const SIMULATOR_URL = "https://simulator.worldcoin.org/";

export function App() {
  const [did, setDid] = useState<string>(DEFAULT_DID);
  const [bind, setBind] = useState<BindStatus>({ kind: "idle" });
  const [check, setCheck] = useState<CheckStatus>({ kind: "idle" });
  // The signed rp_context fetched from the bridge. Once present we mount the
  // <Verifier>, which owns the useIDKitRequest hook (it needs rp_context at
  // construction time).
  const [rpContext, setRpContext] = useState<RpContext | null>(null);

  const didIsValid = did.trim().length > 0;
  const isBusy =
    bind.kind === "loading-context" ||
    bind.kind === "verifying" ||
    bind.kind === "submitting";

  // POST the full IDKit v4 result verbatim to the bridge. Stable identity
  // (deps: did) so the Verifier's submit effect doesn't re-fire on every render.
  const submitProof = useCallback(async (result: IDKitResult): Promise<void> => {
    setBind({ kind: "submitting" });
    try {
      const res = await fetch(`${bridgeBaseUrl}/bind-did`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ did, worldProof: result }),
      });
      const body = await res.json().catch(() => ({}));

      if (res.status === 200 && body?.ok) {
        setBind({ kind: "bound", did: body.did ?? did, txInfo: body.txInfo ?? {} });
        return;
      }
      if (res.status === 409) {
        setBind({
          kind: "conflict",
          message: body?.error ?? "This human is already bound to a DID.",
        });
        return;
      }
      if (res.status === 400) {
        setBind({
          kind: "verify-error",
          code: body?.code,
          detail: body?.detail ?? body?.error,
        });
        return;
      }
      setBind({
        kind: "error",
        message: body?.error ?? body?.detail ?? `Bridge error (HTTP ${res.status}).`,
      });
    } catch (e) {
      setBind({ kind: "error", message: (e as Error).message });
    }
  }, [did]);

  // Stable error handler for the Verifier (so its effect deps don't churn).
  const handleVerifyError = useCallback((message: string) => {
    setBind({ kind: "error", message });
  }, []);

  // Fetch a fresh rp_context, then mount the verifier (which opens the widget).
  async function startVerify(): Promise<void> {
    setBind({ kind: "loading-context" });
    setRpContext(null);
    try {
      const ctx = await fetchRpContext();
      setRpContext(ctx);
      setBind({ kind: "verifying" });
    } catch (e) {
      setBind({ kind: "error", message: (e as Error).message });
    }
  }

  async function handleCheck(): Promise<void> {
    setCheck({ kind: "checking" });
    try {
      const res = await fetch(
        `${bridgeBaseUrl}/is-bound?did=${encodeURIComponent(did)}`,
      );
      const body = await res.json().catch(() => ({}));
      if (res.status === 200) {
        setCheck({ kind: "result", did: body.did ?? did, bound: Boolean(body.bound) });
        return;
      }
      setCheck({
        kind: "error",
        message: body?.error ?? `Bridge error (HTTP ${res.status}).`,
      });
    } catch (e) {
      setCheck({ kind: "error", message: (e as Error).message });
    }
  }

  return (
    <main className="card">
      <header className="card__head">
        <h1>World ID → Midnight DID</h1>
        <p className="muted">
          Prove unique personhood with World ID 4.0, then bind it to your Midnight
          DID. The bridge backend mints the RP context and submits the Midnight
          transaction.
        </p>
      </header>

      <label className="field">
        <span className="field__label">Midnight DID (drives the World ID signal)</span>
        <input
          className="field__input"
          type="text"
          value={did}
          spellCheck={false}
          autoComplete="off"
          placeholder="did:midnight:…"
          onChange={(e) => {
            setDid(e.target.value);
            setBind({ kind: "idle" });
            setCheck({ kind: "idle" });
            setRpContext(null);
          }}
        />
      </label>

      <div className="actions">
        <button
          className="btn btn--primary"
          disabled={!didIsValid || isBusy}
          onClick={() => void startVerify()}
        >
          {bind.kind === "loading-context"
            ? "Minting RP context…"
            : bind.kind === "verifying"
              ? "Waiting for World ID…"
              : bind.kind === "submitting"
                ? "Binding on Midnight…"
                : "Verify with World ID"}
        </button>

        <button
          className="btn"
          disabled={!didIsValid || check.kind === "checking"}
          onClick={() => void handleCheck()}
        >
          {check.kind === "checking" ? "Checking…" : "Check binding"}
        </button>
      </div>

      {/* The Verifier owns the useIDKitRequest hook; mounted only once we have a
          signed rp_context. It auto-opens and renders the QR / connect URL. */}
      {rpContext && bind.kind === "verifying" && (
        <Verifier
          did={did}
          rpContext={rpContext}
          onResult={submitProof}
          onError={handleVerifyError}
        />
      )}

      {bind.kind === "submitting" && (
        <div className="status status--pending">
          <span className="spinner" aria-hidden="true" />
          Submitting the Midnight transaction (~20s)…
        </div>
      )}

      {bind.kind === "bound" && (
        <div className="status status--ok">
          <strong>✓ bound</strong>
          <dl className="kv">
            <dt>DID</dt>
            <dd>{bind.did}</dd>
            {bind.txInfo.txId != null && (
              <>
                <dt>txId</dt>
                <dd className="mono">{bind.txInfo.txId}</dd>
              </>
            )}
            {bind.txInfo.contractAddress != null && (
              <>
                <dt>contract</dt>
                <dd className="mono">{bind.txInfo.contractAddress}</dd>
              </>
            )}
            {bind.txInfo.blockHeight != null && (
              <>
                <dt>block</dt>
                <dd className="mono">{bind.txInfo.blockHeight}</dd>
              </>
            )}
          </dl>
        </div>
      )}

      {bind.kind === "conflict" && (
        <div className="status status--warn">
          <strong>This human is already bound to a DID.</strong>
          {bind.message && <p className="muted small">{bind.message}</p>}
        </div>
      )}

      {bind.kind === "verify-error" && (
        <div className="status status--err">
          <strong>World verification failed.</strong>
          {bind.code && (
            <p className="small">
              code: <span className="mono">{bind.code}</span>
            </p>
          )}
          {bind.detail && <p className="muted small">{bind.detail}</p>}
        </div>
      )}

      {bind.kind === "error" && (
        <div className="status status--err">
          <strong>Something went wrong.</strong>
          <p className="muted small">{bind.message}</p>
        </div>
      )}

      {check.kind === "result" && (
        <div className={`status ${check.bound ? "status--ok" : "status--warn"}`}>
          <strong>{check.bound ? "✓ bound" : "not bound"}</strong>
          <p className="muted small mono">{check.did}</p>
        </div>
      )}

      {check.kind === "error" && (
        <div className="status status--err">
          <strong>Could not check binding.</strong>
          <p className="muted small">{check.message}</p>
        </div>
      )}

      <footer className="card__foot muted small">
        <span>{idkitConfig.appId}</span>
        <span>·</span>
        <span>action: {idkitConfig.action}</span>
        <span>·</span>
        <span>{idkitConfig.environment}</span>
        <span>·</span>
        <span>{bridgeBaseUrl}</span>
        <span>·</span>
        <a href={SIMULATOR_URL} target="_blank" rel="noreferrer">
          World ID simulator
        </a>
      </footer>
    </main>
  );
}

// ---------------------------------------------------------------------------
// Verifier: owns the v4 useIDKitRequest hook. The hook builds the request from
// the (already-signed) rp_context, exposes the connectorURI (QR / connect link
// to paste into the simulator), and resolves with the full IDKit v4 result.
// ---------------------------------------------------------------------------
function Verifier(props: {
  did: string;
  rpContext: RpContext;
  onResult: (result: IDKitResult) => void;
  onError: (message: string) => void;
}) {
  const { did, rpContext, onResult, onError } = props;

  // The hook builds the request and exposes its lifecycle as state. Note: the
  // hook config (IDKitRequestHookConfig) does NOT take handleVerify/onSuccess —
  // those are widget-only. We observe `result` / `errorCode` and react below.
  const idkit = useIDKitRequest({
    app_id: idkitConfig.appId,
    action: idkitConfig.action,
    environment: idkitConfig.environment,
    rp_context: rpContext,
    // orbLegacy returns a World ID 3.0-compatible proof; allow_legacy_proofs
    // must be true to accept the legacy fallback. The DID is the signal.
    allow_legacy_proofs: true,
    preset: orbLegacy({ signal: did }),
  });

  // Auto-open the request once (guard against repeated open() on re-render).
  const open = idkit.open;
  const openedRef = useRef(false);
  useEffect(() => {
    if (openedRef.current) return;
    openedRef.current = true;
    open();
  }, [open]);

  // Forward the result to the bridge EXACTLY ONCE. The hook keeps re-resolving
  // `result` across renders, so without this guard the effect re-fires and
  // floods /bind-did with duplicate calls — the UI then flickers between the
  // 409 "already bound" and transient errors. A ref makes it fire once per
  // mount; starting a new verification mounts a fresh Verifier (rp_context is
  // reset to null first), which resets the ref.
  const handledRef = useRef(false);
  const result = idkit.result;
  useEffect(() => {
    if (handledRef.current) return;
    if (idkit.isSuccess && result) {
      handledRef.current = true;
      onResult(result);
    } else if (idkit.isError) {
      handledRef.current = true;
      onError(`World ID error: ${idkit.errorCode ?? "unknown"}`);
    }
  }, [idkit.isSuccess, idkit.isError, idkit.errorCode, result, onResult, onError]);

  if (!idkit.connectorURI) return null;

  return (
    <div className="status status--pending">
      <p className="small">
        Scan this in the{" "}
        <a href={SIMULATOR_URL} target="_blank" rel="noreferrer">
          World ID simulator
        </a>{" "}
        (or World App), or paste the connect URL:
      </p>
      <p className="mono small" style={{ wordBreak: "break-all" }}>
        {idkit.connectorURI}
      </p>
      <img
        alt="World ID connect QR"
        width={200}
        height={200}
        src={`https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(
          idkit.connectorURI,
        )}`}
      />
    </div>
  );
}
