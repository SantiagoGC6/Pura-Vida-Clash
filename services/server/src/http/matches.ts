import { getRecentMatches, getMatchById, updateProofStatus, updateSettleTxHash } from "../db";
import {
  PURAVIDACLASH_CONTRACT,
  GAME_HUB_CONTRACT,
  VERIFIER_CONTRACT,
  verifySettleTxOnChain,
  verifyTxOnChain,
} from "../stellar";
import { corsHeaders } from "./cors";

export async function handleMatches(req: Request, url: URL): Promise<Response | null> {
  // Match history endpoints (strip sensitive fields for public API)
  if (url.pathname === "/api/matches") {
    const matches = getRecentMatches().map(({ proofArtifacts: _pa, ...rest }) => rest);
    return Response.json(matches, { headers: corsHeaders });
  }
  const matchStatusMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/status$/);
  if (matchStatusMatch) {
    const matchId = matchStatusMatch[1]!;
    const record = getMatchById(matchId);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    return Response.json({ id: record.id, proofStatus: record.proofStatus }, { headers: corsHeaders });
  }
  const matchProofMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/proof$/);
  if (matchProofMatch) {
    const matchId = matchProofMatch[1]!;
    const record = getMatchById(matchId);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    if (!record.proofArtifacts) {
      return Response.json({ error: "Proof not yet available" }, { status: 404, headers: corsHeaders });
    }
    return Response.json(record.proofArtifacts, { headers: corsHeaders });
  }
  // ── Match detail endpoint ──────────────────────────────
  const matchDetailMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/detail$/);
  if (matchDetailMatch) {
    const matchId = matchDetailMatch[1]!;
    const record = getMatchById(matchId);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    return Response.json(
      {
        ...record,
        contractAddress: PURAVIDACLASH_CONTRACT,
        verifierAddress: VERIFIER_CONTRACT,
        gameHubAddress: GAME_HUB_CONTRACT,
      },
      { headers: corsHeaders },
    );
  }

  // ── Client-triggered settle notification ──────────────
  const matchSettleMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/settle$/);
  if (req.method === "POST" && matchSettleMatch) {
    const matchId = matchSettleMatch[1]!;
    const record = getMatchById(matchId);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    if (record.proofStatus !== "verified") {
      return Response.json({ error: "Match not in verified state" }, { status: 400, headers: corsHeaders });
    }
    const body = await req.json().catch(() => ({}) as Record<string, unknown>);
    const txHash = body?.txHash;
    if (!txHash || typeof txHash !== "string") {
      return Response.json({ error: "txHash required" }, { status: 400, headers: corsHeaders });
    }
    // Validate txHash looks like a Stellar transaction hash (64 hex chars)
    if (!/^[0-9a-fA-F]{64}$/.test(txHash)) {
      return Response.json({ error: "Invalid txHash format" }, { status: 400, headers: corsHeaders });
    }
    // Verify the transaction on-chain: if sessionId is known, check it called settle_match
    // on our contract with the right session ID; otherwise fall back to success-only check
    const txVerified =
      record.sessionId !== undefined
        ? await verifySettleTxOnChain(txHash, record.sessionId)
        : await verifyTxOnChain(txHash);
    if (!txVerified) {
      return Response.json(
        { error: "Transaction not found, not successful, or does not match this match" },
        { status: 400, headers: corsHeaders },
      );
    }
    updateProofStatus(matchId, "settled");
    updateSettleTxHash(matchId, txHash);
    return Response.json({ ok: true, proofStatus: "settled" }, { headers: corsHeaders });
  }
  return null;
}
