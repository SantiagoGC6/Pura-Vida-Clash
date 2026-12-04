import {
  proveMatch,
  claimNextJob,
  getJobTranscript,
  submitJobResult,
  isWorkerOnline,
  getJob,
  type ProofArtifacts,
} from "../prover";
import {
  getMatchById,
  getProverTranscript,
  updateBoundlessRequestId,
  updateBoundlessTxHash,
  updateProofStatus,
  updateProofTimestamps,
} from "../db";
import { autoSettleMatch } from "../settlement";
import { createLogger } from "../logger";
import { corsHeaders } from "./cors";

const log = createLogger("worker");

export async function handleWorker(req: Request, url: URL): Promise<Response | null> {
  // ── Worker API (prover worker polls these) ──────────────

  // Worker API authentication (always required)
  if (url.pathname.startsWith("/api/worker/")) {
    const workerKey = process.env.WORKER_API_KEY;
    const auth = req.headers.get("Authorization");
    if (!workerKey || auth !== `Bearer ${workerKey}`) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
  }

  // Worker polls this — also serves as heartbeat
  if (url.pathname === "/api/worker/poll") {
    const job = claimNextJob();
    if (job) {
      return Response.json({ matchId: job.matchId }, { headers: corsHeaders });
    }
    return Response.json({ matchId: null }, { headers: corsHeaders });
  }

  // Worker downloads transcript for a claimed job
  const workerInputMatch = url.pathname.match(/^\/api\/worker\/input\/([a-zA-Z0-9_-]+)$/);
  if (workerInputMatch) {
    const matchId = workerInputMatch[1]!;
    const transcript = getJobTranscript(matchId);
    if (!transcript) {
      return Response.json({ error: "Job not found" }, { status: 404, headers: corsHeaders });
    }
    return Response.json(transcript, { headers: corsHeaders });
  }

  // Worker submits proof result
  if (req.method === "POST" && url.pathname.match(/^\/api\/worker\/result\/([a-zA-Z0-9_-]+)$/)) {
    const matchId = url.pathname.match(/^\/api\/worker\/result\/([a-zA-Z0-9_-]+)$/)![1]!;
    try {
      const body = (await req.json()) as {
        seal: string;
        journal: string;
        imageId: string;
        boundlessRequestId?: string;
        boundlessTxHash?: string;
      };
      // 1E: Validate proof artifacts are valid hex with correct lengths
      // Seal: 260 bytes (520 hex) with selector, or 256 bytes (512 hex) without
      // ImageId: 32 bytes (64 hex)
      if (
        typeof body.seal !== "string" ||
        typeof body.journal !== "string" ||
        typeof body.imageId !== "string" ||
        !/^[0-9a-fA-F]{512}([0-9a-fA-F]{8})?$/.test(body.seal) ||
        !/^[0-9a-fA-F]{152}$/.test(body.journal) ||
        !/^[0-9a-fA-F]{64}$/.test(body.imageId)
      ) {
        return Response.json({ error: "Invalid proof artifacts" }, { status: 400, headers: corsHeaders });
      }
      // Save Boundless request ID and tx hash if provided by worker
      log.info("Worker result received", {
        matchId,
        requestId: body.boundlessRequestId ?? "none",
        txHash: body.boundlessTxHash ?? "none",
      });
      if (body.boundlessRequestId && typeof body.boundlessRequestId === "string") {
        updateBoundlessRequestId(matchId, body.boundlessRequestId);
      }
      if (body.boundlessTxHash && typeof body.boundlessTxHash === "string") {
        updateBoundlessTxHash(matchId, body.boundlessTxHash);
      }
      const job = submitJobResult(matchId, body);
      if (!job) {
        return Response.json({ error: "Job not found" }, { status: 404, headers: corsHeaders });
      }
      // The onResult callback on the job handles match record update + settlement
      return Response.json({ ok: true }, { headers: corsHeaders });
    } catch {
      return Response.json({ error: "Invalid body" }, { status: 400, headers: corsHeaders });
    }
  }

  // Worker status (for dashboard/debugging)
  if (url.pathname === "/api/worker/status") {
    return Response.json({ online: isWorkerOnline() }, { headers: corsHeaders });
  }

  // Admin: re-prove a stuck match from its stored transcript (worker API key required)
  const reprovenMatch = url.pathname.match(/^\/api\/admin\/reprove\/([a-zA-Z0-9_-]+)$/);
  if (req.method === "POST" && reprovenMatch) {
    const apiKey = req.headers.get("x-api-key");
    if (!apiKey || apiKey !== process.env.WORKER_API_KEY) {
      return Response.json({ error: "Unauthorized" }, { status: 401, headers: corsHeaders });
    }
    const matchId = reprovenMatch[1]!;
    const record = getMatchById(matchId);
    if (!record) return Response.json({ error: "Match not found" }, { status: 404, headers: corsHeaders });
    if (record.proofStatus === "settled") {
      return Response.json({ error: "Match already settled" }, { status: 400, headers: corsHeaders });
    }
    // M2 hardening: refuse to requeue an in-flight prove. Without this, a
    // leaked WORKER_API_KEY can spam reprove on the same matchId during the
    // 5-min claim timeout and burn Boundless mainnet ETH each iteration.
    if (record.proofStatus === "proving" || getJob(matchId)) {
      return Response.json({ error: "Already proving" }, { status: 409, headers: corsHeaders });
    }
    const transcript = getProverTranscript(matchId);
    if (!transcript)
      return Response.json({ error: "No prover transcript stored for match" }, { status: 404, headers: corsHeaders });
    updateProofStatus(matchId, "proving");
    const proofRequestedAt = Date.now();
    const onProofResult = (artifacts: ProofArtifacts | null, source?: string) => {
      if (artifacts) {
        updateProofTimestamps(matchId, proofRequestedAt, Date.now(), source || "unknown");
        updateProofStatus(matchId, "verified", artifacts);
        if (artifacts.boundlessRequestId) updateBoundlessRequestId(matchId, artifacts.boundlessRequestId);
        const sessionId = record.sessionId ?? 0;
        autoSettleMatch(matchId, sessionId, artifacts);
      } else {
        updateProofStatus(matchId, "pending");
      }
    };
    proveMatch(
      matchId,
      transcript,
      onProofResult,
      (requestId) => updateBoundlessRequestId(matchId, requestId),
      (txHash) => updateBoundlessTxHash(matchId, txHash),
    );
    log.info("Admin re-prove triggered", { matchId });
    return Response.json({ ok: true, matchId }, { headers: corsHeaders });
  }
  return null;
}
