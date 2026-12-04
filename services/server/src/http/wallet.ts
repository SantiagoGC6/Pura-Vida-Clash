import { base64UrlDecode, deriveSmartAccountAddress, verifyPasskeyAssertion } from "../passkey";
import { createLogger } from "../logger";
import { allSockets } from "../state";
import { corsHeaders } from "./cors";

const log = createLogger("wallet");

// Reusable verification tokens: address → { token, issuedAt } (24h TTL, lost on server restart)
const verifiedTokens = new Map<string, { token: string; issuedAt: number }>();
const VERIFIED_TOKEN_TTL = 24 * 60 * 60 * 1000; // 24 hours
// Prune expired tokens every 10 minutes
setInterval(
  () => {
    const now = Date.now();
    for (const [addr, entry] of verifiedTokens) {
      if (now - entry.issuedAt > VERIFIED_TOKEN_TTL) verifiedTokens.delete(addr);
    }
  },
  10 * 60 * 1000,
);

export async function handleWallet(req: Request, url: URL): Promise<Response | null> {
  // ── Wallet register/revalidate endpoints ─────────────────
  if (req.method === "POST" && url.pathname === "/api/wallet/register") {
    try {
      const body = (await req.json()) as {
        address: string;
        credentialId: string;
        publicKey?: string;
        assertion?: { authenticatorData: string; clientDataJSON: string; signature: string };
      };
      if (!body.address || !/^C[A-Z2-7]{55}$/.test(body.address)) {
        return Response.json({ error: "Invalid address" }, { status: 400, headers: corsHeaders });
      }
      if (!body.credentialId) {
        return Response.json({ error: "Missing credentialId" }, { status: 400, headers: corsHeaders });
      }
      // Verify credentialId → address derivation matches claimed address
      // (deterministic and unforgeable — core security check)
      const derivedAddress = deriveSmartAccountAddress(body.credentialId);
      if (derivedAddress !== body.address) {
        log.warn("Address derivation mismatch", { claimed: body.address, derived: derivedAddress });
        return Response.json({ error: "Address derivation mismatch" }, { status: 403, headers: corsHeaders });
      }
      // If public key provided, verify format and optionally verify assertion signature
      if (body.publicKey) {
        const pubKeyBytes = base64UrlDecode(body.publicKey);
        if (pubKeyBytes.length !== 65 || pubKeyBytes[0] !== 0x04) {
          return Response.json({ error: "Invalid public key format" }, { status: 400, headers: corsHeaders });
        }
        // If assertion present (login path), verify P-256 signature
        if (body.assertion) {
          const sigValid = await verifyPasskeyAssertion(pubKeyBytes, body.assertion);
          if (!sigValid) {
            return Response.json({ error: "Assertion signature invalid" }, { status: 403, headers: corsHeaders });
          }
        }
      }
      // Mark all matching WS connections as verified
      for (const ws of allSockets) {
        if (ws.data.walletAddress === body.address) {
          ws.data.walletVerified = true;
        }
      }
      // Issue reusable token
      const token = crypto.randomUUID();
      verifiedTokens.set(body.address, { token, issuedAt: Date.now() });
      return Response.json({ verified: true, token }, { headers: corsHeaders });
    } catch (err) {
      log.error("Wallet register error", { error: (err as Error).message });
      return Response.json({ error: "Invalid body" }, { status: 400, headers: corsHeaders });
    }
  }

  // Revalidate with a previously issued token (no passkey prompt needed)
  if (req.method === "POST" && url.pathname === "/api/wallet/revalidate") {
    try {
      const body = (await req.json()) as { address: string; token: string };
      if (!body.address || !body.token || !/^C[A-Z2-7]{55}$/.test(body.address)) {
        return Response.json({ verified: false }, { headers: corsHeaders });
      }
      const stored = verifiedTokens.get(body.address);
      if (!stored || stored.token !== body.token || Date.now() - stored.issuedAt > VERIFIED_TOKEN_TTL) {
        if (stored && Date.now() - stored.issuedAt > VERIFIED_TOKEN_TTL) verifiedTokens.delete(body.address);
        return Response.json({ verified: false }, { headers: corsHeaders });
      }
      // Token matches — mark all matching WebSocket connections as verified
      for (const ws of allSockets) {
        if (ws.data.walletAddress === body.address) {
          ws.data.walletVerified = true;
        }
      }
      return Response.json({ verified: true }, { headers: corsHeaders });
    } catch {
      return Response.json({ verified: false }, { headers: corsHeaders });
    }
  }
  return null;
}
