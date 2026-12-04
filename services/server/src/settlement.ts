import { settleMatchOnChain } from "./stellar";
import type { ProofArtifacts } from "./prover";
import { updateProofStatus, updateSettleTxHash, updateTranscriptCid } from "./db";
import { createLogger } from "./logger";

const log = createLogger("settlement");

/** Auto-settle a match on-chain after proof is verified. */
export function autoSettleMatch(matchId: string, sessionId: number, artifacts: ProofArtifacts) {
  if (!process.env.STELLAR_ADMIN_SECRET) return;
  const rawSeal = Buffer.from(artifacts.seal, "hex");
  // Contract expects 260 bytes: 4-byte Groth16 verifier selector + 256-byte proof
  // Selector = first 4 bytes of Groth16ReceiptVerifierParameters digest (risc0 3.0.x)
  const GROTH16_SELECTOR = Buffer.from("73c457ba", "hex");
  const sealBytes =
    rawSeal.length === 256 ? new Uint8Array(Buffer.concat([GROTH16_SELECTOR, rawSeal])) : new Uint8Array(rawSeal); // already has selector (260 bytes)
  const journalBytes = new Uint8Array(Buffer.from(artifacts.journal, "hex"));
  settleMatchOnChain(sessionId, sealBytes, journalBytes)
    .then((hash) => {
      if (hash) {
        updateProofStatus(matchId, "settled");
        updateSettleTxHash(matchId, hash);
        log.info("Auto-settled match", { matchId, txHash: hash });
      } else {
        log.error("Auto-settle returned no tx hash", { matchId });
        // Leave as "verified" so manual settle can retry
      }
    })
    .catch((err) => {
      log.error("Auto-settle failed", { matchId, error: (err as Error).message });
      // Leave as "verified" so manual settle can retry
    });
}

/** Pin transcript JSON to IPFS via Pinata and store the CID. */
export async function pinTranscriptToIPFS(matchId: string, transcript: object) {
  const jwt = process.env.PINATA_JWT;
  if (!jwt) return;
  try {
    const res = await fetch("https://api.pinata.cloud/pinning/pinJSONToIPFS", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${jwt}`,
      },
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
    const cid = data.IpfsHash;
    updateTranscriptCid(matchId, cid);
    log.info("Transcript pinned to IPFS", { matchId, cid });
  } catch (err) {
    log.error("Failed to pin transcript to IPFS", { matchId, error: (err as Error).message });
  }
}
