/**
 * Every match is recorded on Stellar: the server opens it when gameplay starts and closes it
 * with the result and the SHA-256 of the transcript when it ends. Casual, ranked and matches
 * against the bot alike; bot-vs-bot exhibitions are not recorded.
 */
import type { GameRoom } from "./GameRoom";
import { updateChainStatus, updateFinishTxHash, updateStartTxHash, updateTranscriptCid } from "./db";
import { cancelMatchOnChain, finishMatchOnChain, onChainEnabled, startMatchOnChain } from "./stellar";
import { createLogger } from "./logger";

const log = createLogger("onchain");

/** SHA-256 of the transcript JSON, exactly as served by /transcript/:roomId. */
export function transcriptHash(transcript: object): Uint8Array {
  return new Uint8Array(new Bun.CryptoHasher("sha256").update(JSON.stringify(transcript)).digest());
}

/** start_match on-chain (fire and forget; the promise is kept on the room for the close). */
export function openMatchOnChain(room: GameRoom): void {
  if (!onChainEnabled() || room.isBotVsBotMatch || room.chainStart) return;
  const [player1, player2] = room.playerNames;
  const [wallet1, wallet2] = room.walletAddresses;
  room.chainStart = startMatchOnChain({
    sessionId: room.sessionId,
    mode: room.mode,
    player1,
    player2,
    wallet1,
    wallet2,
    vsBot: room.isBotMatch,
  }).then((hash) => {
    if (hash) {
      room.startTxHash = hash;
      if (room.matchRecordId) updateStartTxHash(room.matchRecordId, hash);
    }
    return hash;
  });
}

/** finish_match on-chain once the start is confirmed. Updates the match record as it goes. */
export async function closeMatchOnChain(
  matchId: string,
  room: GameRoom,
  winner: number,
  scores: [number, number],
  hash: Uint8Array,
): Promise<void> {
  if (!onChainEnabled() || room.isBotVsBotMatch) return;
  updateChainStatus(matchId, "pending");
  try {
    openMatchOnChain(room);
    let started = await room.chainStart;
    if (!started) {
      // The start may have failed for a transient reason (RPC hiccup): try once more
      room.chainStart = null;
      openMatchOnChain(room);
      started = await room.chainStart;
    }
    if (!started) {
      updateChainStatus(matchId, "failed");
      return;
    }
    if (winner !== 0 && winner !== 1) {
      // Abandoned without a result: remove the open record
      await cancelMatchOnChain(room.sessionId);
      updateChainStatus(matchId, "none");
      return;
    }
    const tx = await finishMatchOnChain(room.sessionId, winner, scores, hash);
    if (tx) {
      updateFinishTxHash(matchId, tx);
      updateChainStatus(matchId, "recorded");
      log.info("Match recorded on-chain", { matchId, sessionId: room.sessionId, tx });
    } else {
      updateChainStatus(matchId, "failed");
    }
  } catch (err) {
    log.error("closeMatchOnChain failed", { matchId, error: (err as Error).message });
    updateChainStatus(matchId, "failed");
  }
}

/** Pin transcript JSON to IPFS via Pinata and store the CID. */
export async function pinTranscriptToIPFS(matchId: string, transcript: object) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return;
  try {
    const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${jwt}` },
      body: JSON.stringify({
        pinataContent: transcript,
        pinataMetadata: { name: `puravidaclash-transcript-${matchId}` },
      }),
    });
    if (!res.ok) {
      log.error("Pinata pin failed", { matchId, status: res.status });
      return;
    }
    const data = (await res.json()) as { IpfsHash: string };
    updateTranscriptCid(matchId, data.IpfsHash);
    log.info("Transcript pinned to IPFS", { matchId, cid: data.IpfsHash });
  } catch (err) {
    log.error("Failed to pin transcript to IPFS", { matchId, error: (err as Error).message });
  }
}
