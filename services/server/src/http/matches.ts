import { getRecentMatches, getMatchById } from "../db";
import { PURAVIDACLASH_CONTRACT, GAME_HUB_CONTRACT } from "../stellar";
import { corsHeaders } from "./cors";

export async function handleMatches(_req: Request, url: URL): Promise<Response | null> {
  // Match history
  if (url.pathname === "/api/matches") {
    return Response.json(getRecentMatches(), { headers: corsHeaders });
  }

  // On-chain record status of one match
  const matchStatusMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/status$/);
  if (matchStatusMatch) {
    const record = getMatchById(matchStatusMatch[1]!);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    return Response.json(
      {
        id: record.id,
        chainStatus: record.chainStatus,
        startTxHash: record.startTxHash ?? null,
        finishTxHash: record.finishTxHash ?? null,
      },
      { headers: corsHeaders },
    );
  }

  // Match detail, with the contracts it was recorded in
  const matchDetailMatch = url.pathname.match(/^\/api\/matches\/([a-zA-Z0-9_-]+)\/detail$/);
  if (matchDetailMatch) {
    const record = getMatchById(matchDetailMatch[1]!);
    if (!record) {
      return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    }
    return Response.json(
      { ...record, contractAddress: PURAVIDACLASH_CONTRACT, gameHubAddress: GAME_HUB_CONTRACT },
      { headers: corsHeaders },
    );
  }
  return null;
}
