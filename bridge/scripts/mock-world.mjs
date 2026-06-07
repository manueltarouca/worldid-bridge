// Tiny local mock of the World ID v4 verify API for E2E testing.
//
// POST <anything> -> 200 { success:true, action:"bind-did", nullifier:"0x<64hex>", ... }
//
// The returned nullifier is configurable per request: if the request body
// contains a `nullifier` field (or nested under worldProof.nullifier), it is
// echoed back; otherwise it defaults to NULLIFIER_A. This lets the same mock
// serve reuse-rejection (same nullifier) and second-human (different nullifier)
// cases.
//
// Run: node scripts/mock-world.mjs   (port from MOCK_PORT, default 8791)
import http from "node:http";

const PORT = Number(process.env.MOCK_PORT ?? 8791);

// Fixed value A — a deterministic 32-byte (64 hex char) nullifier.
const NULLIFIER_A =
  "0x" + "a1".repeat(32); // 0xa1a1...a1 (64 hex chars)

const server = http.createServer((req, res) => {
  if (req.method !== "POST") {
    res.writeHead(405, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ success: false, code: "method_not_allowed" }));
    return;
  }
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    let parsed = {};
    try {
      parsed = body ? JSON.parse(body) : {};
    } catch {
      parsed = {};
    }
    // Allow the caller to drive which nullifier is returned.
    const requested =
      parsed?.nullifier ??
      parsed?.worldProof?.nullifier ??
      NULLIFIER_A;
    const nullifier =
      typeof requested === "string" && requested.length > 0
        ? requested
        : NULLIFIER_A;

    const out = {
      success: true,
      action: "bind-did",
      nullifier,
      verification_level: "orb",
      max_age: 3600,
      created_at: new Date().toISOString(),
    };
    console.log(
      `[mock-world] POST -> 200 nullifier=${nullifier.slice(0, 10)}...`,
    );
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify(out));
  });
});

server.listen(PORT, () => {
  console.log(`[mock-world] listening on http://127.0.0.1:${PORT}`);
  console.log(`[mock-world] default nullifier A = ${NULLIFIER_A}`);
});
