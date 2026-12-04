import type { ServerWebSocket } from "bun";
import { GameRoom, type SocketData } from "./GameRoom";
import { TournamentRoom } from "./TournamentRoom";
import { clientIp, clientKey, parseTally, readCapped, ReportLimiter } from "./totals";
import type { ClientMessage, RoomInfo, GameMode, InputMessage } from "./protocol";
import { generateJoinCode, validateTournamentConfig, validatePartialTournamentConfig } from "./protocol";
import { startMatchOnChain, extendContractTtls } from "./stellar";
import { proveMatch, isWorkerOnline, getPendingProofCount, type ProofArtifacts } from "./prover";
import {
  updateElo,
  getCasualElo,
  updateCasualElo,
  getLeaderboard,
  addTally,
  getTotals,
  insertMatch,
  updateProofStatus,
  generateMatchId,
  updateStartTxHash,
  updateProofTimestamps,
  updateMatchStartTime,
  updateWalletVerified,
  saveTranscript,
  getTranscriptByRoomId,
  saveProverTranscript,
  updateBoundlessRequestId,
  updateBoundlessTxHash,
  markBotVsBot,
  pruneBotVsBotTranscripts,
  backupDatabase,
  insertMatchDraft,
  abandonStaleMatches,
  type MatchRecord,
} from "./db";
import { releaseBotName, randomBotName, createBotSocket, BOT_LEVELS, isBotLevel } from "./BotAI";
import { getNavGraph } from "./bot/NavGraph";
import { MAP_POOL } from "@puravidaclash/sim";
import { BotLobbyManager } from "./BotLobbyManager";
import { isValidUsername } from "./validation";
import { createLogger } from "./logger";
import { allSockets, lobbySockets, rooms, tournaments } from "./state";
import { autoSettleMatch, pinTranscriptToIPFS } from "./settlement";
import { ALLOWED_ORIGIN, corsHeaders } from "./http/cors";
import { handleMatches } from "./http/matches";
import { handleRelayer } from "./http/relayer";
import { serveStatic } from "./http/static";
import { handleWallet } from "./http/wallet";
import { handleWorker } from "./http/worker";

const log = createLogger("server");

const PORT = Number(process.env.PORT) || 3000;
const SERVER_START_TIME = Date.now();
// ── Startup env validation ─────────────────────────────────
{
  const features: string[] = [];
  const warnings: string[] = [];

  if (process.env.STELLAR_ADMIN_SECRET) {
    features.push("on-chain settlement (start_match + auto-settle)");
  } else {
    warnings.push("STELLAR_ADMIN_SECRET not set — on-chain features disabled");
  }

  if (process.env.WORKER_API_KEY) {
    features.push("remote proof worker API");
  } else {
    warnings.push("WORKER_API_KEY not set — remote proof worker disabled");
  }

  if (process.env.CORS_ORIGIN && process.env.CORS_ORIGIN !== "*") {
    features.push(`CORS restricted to ${process.env.CORS_ORIGIN}`);
  }

  if (warnings.length > 0) log.warn("Startup warnings", { warnings });
  if (features.length > 0) log.info("Enabled features", { features });
}

// Mark any matches that were in-progress when the server last stopped as abandoned
{
  const abandoned = abandonStaleMatches();
  if (abandoned > 0) log.warn("Marked in-progress matches as abandoned", { count: abandoned });
}

// ── State ──────────────────────────────────────────────────

function generateRoomId(): string {
  let id: string;
  do {
    id = crypto.randomUUID().slice(0, 12);
  } while (rooms.has(id));
  return id;
}

const botLobbyManager = new BotLobbyManager({
  generateRoomId,
  isJoinCodeInUse,
  broadcastLobby: () => broadcastLobby(),
});

function getVisibleRooms(): RoomInfo[] {
  const list: RoomInfo[] = [];
  for (const room of rooms.values()) {
    if (!room.isEnded() && !room.isPrivate) {
      list.push(room.toInfo());
    }
  }
  // Include fake bot waiting rooms
  list.push(...botLobbyManager.getFakeRooms());
  return list;
}

function broadcastLobby() {
  const msg = JSON.stringify({ type: "lobby", rooms: getVisibleRooms() });
  for (const ws of lobbySockets) {
    try {
      ws.send(msg);
    } catch {
      lobbySockets.delete(ws);
    }
  }
}

function sendLobby(ws: ServerWebSocket<SocketData>) {
  try {
    ws.send(JSON.stringify({ type: "lobby", rooms: getVisibleRooms() }));
  } catch {
    // socket closed
  }
}

function returnToLobby(
  sockets: ServerWebSocket<SocketData>[],
  winner: number,
  roomId: string,
  roomName: string,
  scores: [number, number],
  mode: GameMode,
) {
  const room = rooms.get(roomId);

  // Only update ELO for ranked matches with sufficient input activity (never bots)
  if (mode === "ranked" && !room?.isBotMatch && sockets.length === 2 && winner >= 0 && winner <= 1) {
    const winnerName = sockets[winner]?.data.username;
    const loserName = sockets[1 - winner]?.data.username;
    if (winnerName && loserName) {
      const activity = room?.getInputActivity() ?? [0, 0];
      // Minimum button-state changes required from each player before ELO updates.
      // Prevents farming via AFK alts. Set to 0 to disable (useful for testing).
      // A real match typically produces 100+ changes; 30 is a safe production threshold.
      const MIN_INPUT_CHANGES = 30;
      if (activity[0] >= MIN_INPUT_CHANGES && activity[1] >= MIN_INPUT_CHANGES) {
        updateElo(winnerName, loserName);
      }
    }
  }

  // Update casual ELO for bot matches
  if (room?.isBotMatch && winner >= 0 && winner <= 1) {
    const playerName = sockets[0]?.data.username;
    if (playerName) {
      const botElo = 500 + Math.round(room.currentBotDifficulty * 1000);
      updateCasualElo(playerName, winner === 0, botElo);
    }
  }

  // Record match history
  if (sockets.length === 2) {
    // Reuse the matchId from onMatchStarted (draft already written) or generate a new one
    const matchId = room?.matchRecordId ?? generateMatchId();
    if (room && !room.matchRecordId) room.matchRecordId = matchId;
    const sessionId = room?.sessionId || Date.now() >>> 0;
    const record: MatchRecord = {
      id: matchId,
      sessionId,
      roomName,
      player1: sockets[0]?.data.username || "Player 1",
      player2: sockets[1]?.data.username || "Player 2",
      wallet1: sockets[0]?.data.walletAddress || "",
      wallet2: sockets[1]?.data.walletAddress || "",
      winner,
      scores,
      timestamp: Date.now(),
      proofStatus: mode === "ranked" ? "pending" : "none",
      roomId,
      mode,
      startTxHash: room?.startTxHash || undefined,
    };

    // Set match start time from room
    if (room) {
      record.matchStartTime = room.matchStartTime;
    }

    // Store wallet verification status
    record.wallet1Verified = !!sockets[0]?.data.walletVerified;
    record.wallet2Verified = !!sockets[1]?.data.walletVerified;

    // Trigger proving for ranked matches (never bots), only if match completed naturally (2 winning rounds)
    const rw = room?.roundWinsSnapshot;
    const hasFullResult = rw && (rw[0] >= 2 || rw[1] >= 2);
    if (mode === "ranked" && !room?.isBotMatch && room && hasFullResult) {
      record.proofStatus = "proving";
      const transcript = room.getTranscript();
      const proofRequestedAt = Date.now();
      const onProofResult = (artifacts: ProofArtifacts | null, source?: string) => {
        if (artifacts) {
          updateProofTimestamps(matchId, proofRequestedAt, Date.now(), source || "unknown");
          updateProofStatus(matchId, "verified", artifacts);
          if (artifacts.boundlessRequestId) {
            updateBoundlessRequestId(matchId, artifacts.boundlessRequestId);
          }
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
    }

    insertMatch(record);

    // Belt-and-suspenders: the .then() callback on startMatchOnChain also tries,
    // but this ensures the hash is captured even if the race window was missed.
    if (room?.startTxHash) {
      updateStartTxHash(matchId, room.startTxHash);
    }

    // Save full transcript for replays (persists beyond room cleanup)
    if (room) {
      const fullTranscript = room.getFullTranscript();
      saveTranscript(matchId, fullTranscript);
      // Pin to IPFS for immutable data availability (async, non-blocking)
      void pinTranscriptToIPFS(matchId, fullTranscript);
      // Save prover-format transcript for reprove (config + winning rounds only)
      if (mode === "ranked" && !room.isBotMatch) {
        saveProverTranscript(matchId, room.getTranscript());
      }
    }

    // Store timeline fields that insertMatch doesn't cover
    if (record.matchStartTime) updateMatchStartTime(matchId, record.matchStartTime);
    if (record.wallet1Verified || record.wallet2Verified) {
      updateWalletVerified(matchId, !!record.wallet1Verified, !!record.wallet2Verified);
    }
  }

  // Release bot name for reuse
  if (room?.isBotMatch && room.botName) {
    releaseBotName(room.botName);
  }

  for (const ws of sockets) {
    // Skip bot sockets — they're fake objects that should never enter the lobby
    if (!allSockets.has(ws)) continue;
    lobbySockets.add(ws);
    sendLobby(ws);
  }

  // Schedule room cleanup (keeps transcript accessible for 2 minutes)
  cleanupRoom(roomId);
  broadcastLobby();
}

/** Register match on-chain when gameplay starts (before any rounds). */
function onMatchStarted(room: GameRoom) {
  // Generate matchId now and write a draft record so a crash mid-match leaves a trace.
  if (!room.matchRecordId && room.playerCount === 2) {
    const matchId = generateMatchId();
    room.matchRecordId = matchId;
    const [p1, p2] = room.playerNames;
    const [w1addr, w2addr] = room.walletAddresses;
    insertMatchDraft(
      matchId,
      p1,
      p2,
      w1addr,
      w2addr,
      room.id,
      room.name,
      room.sessionId,
      room.mode,
      room.matchStartTime ?? Date.now(),
    );
  }

  if (room.mode !== "ranked" || room.isBotMatch) return;
  const [w1, w2] = room.walletAddresses;
  if (!w1 || !w2 || !process.env.STELLAR_ADMIN_SECRET) return;
  const seedBytes = new Uint8Array(4);
  new DataView(seedBytes.buffer).setUint32(0, room.currentSeed, true);
  const seedCommit = new Uint8Array(new Bun.CryptoHasher("sha256").update(seedBytes).digest());
  startMatchOnChain(room.sessionId, w1, w2, seedCommit)
    .then((hash) => {
      if (!hash) return;
      room.startTxHash = hash;
      // If match already ended and DB record exists, update directly (race fix)
      if (room.matchRecordId) {
        updateStartTxHash(room.matchRecordId, hash);
      }
    })
    .catch(() => {});
}

function cleanupRoom(roomId: string) {
  const room = rooms.get(roomId);
  if (room?.isEnded()) {
    broadcastLobby();
    // Keep transcript accessible for 2 minutes, then delete
    setTimeout(() => rooms.delete(roomId), 2 * 60 * 1000);
  }
}

function findRoomByJoinCode(code: string): GameRoom | undefined {
  const upperCode = code.toUpperCase();
  for (const room of rooms.values()) {
    if (room.joinCode === upperCode && room.isWaiting()) {
      return room;
    }
  }
  return undefined;
}

/** Check if a join code is already in use by any room or tournament. */
function isJoinCodeInUse(code: string): boolean {
  for (const room of rooms.values()) {
    if (room.joinCode === code && !room.isEnded()) return true;
  }
  for (const t of tournaments.values()) {
    if (t.joinCode === code && t.status !== "ended") return true;
  }
  return false;
}

/** Ensure a room/tournament's join code is globally unique; re-roll if collision. */
function ensureUniqueJoinCode(entity: { joinCode: string }) {
  let attempts = 0;
  while (isJoinCodeInUse(entity.joinCode) && attempts++ < 100) {
    entity.joinCode = generateJoinCode();
  }
}

// ── Server ─────────────────────────────────────────────────

// The totals are public and read from other sites (patch.gg); reports are sent as text/plain so
// browsers make no preflight
const totalsHeaders: Record<string, string> = { ...corsHeaders, "Access-Control-Allow-Origin": "*" };

// One match report per client per 20 s: a match takes longer than that
const tallyLimiter = new ReportLimiter(20_000);
const MAX_TALLY_BYTES = 4096;

// Simple per-IP rate limiter for HTTP API endpoints
const httpRateMap = new Map<string, { count: number; resetAt: number }>();
const HTTP_RATE_WINDOW = 60_000; // 1 minute window
const HTTP_RATE_LIMIT = 120; // max requests per window per IP

const HTTP_RATE_MAX_ENTRIES = 50_000;

function checkHttpRate(ip: string): boolean {
  const now = Date.now();
  let entry = httpRateMap.get(ip);
  if (!entry || now >= entry.resetAt) {
    // Evict if map is too large
    if (!entry && httpRateMap.size >= HTTP_RATE_MAX_ENTRIES) return false;
    entry = { count: 0, resetAt: now + HTTP_RATE_WINDOW };
    httpRateMap.set(ip, entry);
  }
  entry.count++;
  return entry.count <= HTTP_RATE_LIMIT;
}
// Prune stale rate entries every 5 minutes
setInterval(
  () => {
    const now = Date.now();
    for (const [ip, entry] of httpRateMap) {
      if (now >= entry.resetAt) httpRateMap.delete(ip);
    }
  },
  5 * 60 * 1000,
);

// Bots navigate with a per-arena graph; build them once at startup (about 1 s for all arenas)
setTimeout(() => {
  for (const map of MAP_POOL) getNavGraph(map);
}, 0);

const server = Bun.serve<SocketData>({
  port: PORT,

  async fetch(req, server) {
    const url = new URL(req.url);

    if (req.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: corsHeaders });
    }

    // Rate limit API endpoints
    // Totals have their own limits; on cross-site title screens they'd fill the shared bucket
    if (url.pathname.startsWith("/api/") && url.pathname !== "/api/totals" && url.pathname !== "/api/tally") {
      const ip = clientKey(clientIp(server.requestIP(req)?.address, req.headers));
      if (!checkHttpRate(ip)) {
        return Response.json({ error: "Too many requests" }, { status: 429, headers: corsHeaders });
      }
    }

    // Lightweight ping endpoint for region latency measurement
    if (url.pathname === "/api/ping") {
      return new Response("ok", { headers: corsHeaders });
    }

    // Resolve a join code — returns whether this server has a matching room/tournament
    {
      const resolveMatch = url.pathname.match(/^\/api\/resolve-code\/([A-Za-z]{5})$/);
      if (resolveMatch) {
        const code = resolveMatch[1]!.toUpperCase();
        // Check game rooms (including private)
        const room = findRoomByJoinCode(code);
        if (room) {
          return Response.json({ found: true, type: "room" }, { headers: corsHeaders });
        }
        // Check bot lobby fake rooms
        const fakeRoom = botLobbyManager.findByJoinCode(code);
        if (fakeRoom) {
          return Response.json({ found: true, type: "room" }, { headers: corsHeaders });
        }
        // Check tournaments
        for (const t of tournaments.values()) {
          if (t.joinCode === code && t.status === "waiting") {
            return Response.json({ found: true, type: "tournament" }, { headers: corsHeaders });
          }
        }
        return Response.json({ found: false }, { headers: corsHeaders });
      }
    }

    const relayed = await handleRelayer(req, url);
    if (relayed) return relayed;

    // Redirect raw IP access to canonical hostname
    const host = req.headers.get("host") || "";
    const canonicalHost = process.env.CANONICAL_HOST;
    if (canonicalHost && !host.startsWith(canonicalHost) && /^\d+\.\d+\.\d+\.\d+/.test(host)) {
      return new Response(null, {
        status: 301,
        headers: {
          Location: `https://${canonicalHost}${url.pathname}${url.search}`,
          "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
        },
      });
    }

    // WebSocket upgrade
    if (url.pathname === "/ws") {
      // Validate Origin header to prevent cross-site WebSocket hijacking
      const origin = req.headers.get("origin") ?? "";
      if (ALLOWED_ORIGIN !== "*" && origin && origin !== ALLOWED_ORIGIN) {
        return new Response("Forbidden origin", { status: 403 });
      }
      const upgraded = server.upgrade(req, {
        data: {
          roomId: null,
          playerId: -1,
          username: "",
          walletAddress: "",
          character: 0,
          awayCharacter: 1,
          tournamentId: null,
          msgCount: 0,
          msgResetTime: Date.now(),
        },
      });
      if (!upgraded) {
        return new Response("WebSocket upgrade failed", {
          status: 400,
          headers: corsHeaders,
        });
      }
      return undefined;
    }

    // Room list (HTTP)
    if (url.pathname === "/rooms") {
      return Response.json(getVisibleRooms(), { headers: corsHeaders });
    }

    // Transcript endpoint
    const transcriptMatch = url.pathname.match(/^\/transcript\/([a-zA-Z0-9_-]+)$/);
    if (transcriptMatch) {
      const roomId = transcriptMatch[1]!;
      // Try in-memory room first (still active or recently ended)
      const room = rooms.get(roomId);
      if (room) {
        if (!room.isEnded()) {
          return Response.json({ error: "Match still in progress" }, { status: 400, headers: corsHeaders });
        }
        return Response.json(room.getFullTranscript(), { headers: corsHeaders });
      }
      // Fall back to DB (room already cleaned up)
      const saved = getTranscriptByRoomId(roomId);
      if (saved) {
        return Response.json(saved, { headers: corsHeaders });
      }
      return Response.json({ error: "Transcript not found" }, { status: 404, headers: corsHeaders });
    }

    // World totals: every site's matches add to them, and any site's title screen reads them
    if (url.pathname === "/api/totals") {
      return Response.json(getTotals(), { headers: totalsHeaders });
    }
    if (req.method === "POST" && url.pathname === "/api/tally") {
      const ip = clientKey(clientIp(server.requestIP(req)?.address, req.headers));
      const at = Date.now();
      if (!tallyLimiter.take(ip, at)) return new Response(null, { status: 429, headers: totalsHeaders });
      // A report is a few hundred bytes: stop reading past the cap, and keep the slot used
      const text = await readCapped(req, MAX_TALLY_BYTES).catch(() => "");
      if (text === null) return new Response(null, { status: 413, headers: totalsHeaders });
      const tally = parseTally(text);
      if (!tally) {
        tallyLimiter.release(ip, at);
        return new Response(null, { status: 400, headers: totalsHeaders });
      }
      try {
        addTally(tally);
      } catch (err) {
        tallyLimiter.release(ip, at);
        console.error("[totals] not added", err);
        return new Response(null, { status: 500, headers: totalsHeaders });
      }
      return new Response(null, { status: 204, headers: totalsHeaders });
    }

    // Leaderboard endpoint
    if (url.pathname === "/api/leaderboard") {
      return Response.json(getLeaderboard(), { headers: corsHeaders });
    }

    for (const handle of [handleMatches, handleWallet, handleWorker]) {
      const res = await handle(req, url);
      if (res) return res;
    }

    // API status endpoint
    if (url.pathname === "/api/status") {
      const activeRoomList = [...rooms.values()].filter((r) => !r.isEnded());
      return Response.json(
        {
          name: "puravidaclash-server",
          region: process.env.SERVER_REGION || "unknown",
          uptimeSeconds: Math.floor((Date.now() - SERVER_START_TIME) / 1000),
          activeRooms: activeRoomList.length,
          activeMatches: activeRoomList.filter((r) => r.status === "playing").length,
          activeTournaments: [...tournaments.values()].filter((t) => t.status !== "ended").length,
          lobbyClients: lobbySockets.size,
          totalClients: allSockets.size,
          pendingProofs: getPendingProofCount(),
          workerOnline: isWorkerOnline(),
        },
        { headers: corsHeaders },
      );
    }

    return serveStatic(url);
  },

  websocket: {
    open(ws: ServerWebSocket<SocketData>) {
      allSockets.add(ws);
      lobbySockets.add(ws);
      sendLobby(ws);
    },

    message(ws: ServerWebSocket<SocketData>, message: string | Buffer) {
      // Rate limiting: 180 msgs/sec
      const now = Date.now();
      if (now - ws.data.msgResetTime > 1000) {
        ws.data.msgCount = 0;
        ws.data.msgResetTime = now;
      }
      if (++ws.data.msgCount > 180) return;

      // Reject oversized messages (prevent JSON.parse DoS)
      const msgLen = typeof message === "string" ? message.length : message.byteLength;
      if (msgLen > 4096) return;

      let msg: ClientMessage;
      try {
        msg = JSON.parse(typeof message === "string" ? message : message.toString());
      } catch {
        return;
      }

      // ── Ping/pong (RTT measurement) ─────────────────────
      if (msg.type === "ping") {
        const t = typeof msg.t === "number" ? msg.t : 0;
        ws.send(JSON.stringify({ type: "pong", t }));
        return;
      }

      // ── List rooms ───────────────────────────────────────
      if (msg.type === "list_rooms") {
        sendLobby(ws);
        return;
      }

      // ── Set username ───────────────────────────────────────
      if (msg.type === "set_username") {
        const name = (msg.username ?? "").trim();
        if (!isValidUsername(name)) {
          ws.send(JSON.stringify({ type: "error", message: "Invalid username. Use 1-7 alphanumeric characters." }));
          return;
        }
        ws.data.username = name;
        return;
      }

      // ── Set wallet address ──────────────────────────────────
      if (msg.type === "set_wallet") {
        const addr = (msg.address ?? "").trim();
        if (addr && /^[CG][A-Z2-7]{55}$/.test(addr)) {
          ws.data.walletAddress = addr;
          // Don't trust client-supplied verified flag; require server-side verification
          ws.data.walletVerified = false;
        } else {
          // Empty or invalid address = wallet disconnected — clear verified state
          ws.data.walletAddress = "";
          ws.data.walletVerified = false;
        }
        return;
      }

      // Store character choices from any room-related message
      if ("character" in msg && typeof msg.character === "number") {
        const ch = msg.character;
        if (ch >= 0 && ch <= 3) ws.data.character = ch;
      }
      if ("awayCharacter" in msg && typeof msg.awayCharacter === "number") {
        const ch = msg.awayCharacter;
        if (ch >= 0 && ch <= 3) ws.data.awayCharacter = ch;
      }

      // ── Leave room / tournament ────────────────────────
      if (msg.type === "leave") {
        const roomId = ws.data.roomId;
        if (roomId) {
          const room = rooms.get(roomId);
          if (room?.handleLeave(ws.data.playerId)) {
            lobbySockets.add(ws);
            sendLobby(ws);
            if (room.isEnded()) rooms.delete(roomId);
            broadcastLobby();
          }
        }
        const tournamentId = ws.data.tournamentId;
        if (tournamentId) {
          const tournament = tournaments.get(tournamentId);
          if (tournament) {
            tournament.handleDisconnect(ws);
            ws.data.tournamentId = null;
            lobbySockets.add(ws);
            sendLobby(ws);
            if (tournament.participantCount === 0) tournaments.delete(tournamentId);
          }
        }
        return;
      }

      // ── Create room ─────────────────────────────────────
      if (msg.type === "create") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room or tournament" }));
          return;
        }

        const isPrivate = !!msg.isPrivate;
        const mode: GameMode = msg.mode === "ranked" ? "ranked" : "casual";
        if (mode === "ranked" && !ws.data.walletVerified) {
          ws.send(JSON.stringify({ type: "error", message: "Verified wallet required for ranked" }));
          return;
        }
        const name = isPrivate ? "Private Match" : "Public Match";
        const roomId = generateRoomId();
        const room = new GameRoom(roomId, name, ws, isPrivate, mode);
        ensureUniqueJoinCode(room);
        room.onEnded = returnToLobby;
        room.onStarted = onMatchStarted;
        rooms.set(roomId, room);
        lobbySockets.delete(ws);
        broadcastLobby();

        // Auto-add bot after 5s if no human joins (casual only, not private)
        if (mode === "casual" && !isPrivate) {
          const playerElo = getCasualElo(ws.data.username || "");
          const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
          botLobbyManager.watchHumanRoom(roomId, () => {
            if (room.isWaiting()) room.addBot(difficulty);
          });
        }
        return;
      }

      // ── Join by room ID ────────────────────────────────────
      if (msg.type === "join_room") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room or tournament" }));
          return;
        }

        // Check if this is a fake bot lobby room
        const fakeRoom = botLobbyManager.getFakeRoom(msg.roomId);
        if (fakeRoom) {
          const botName = botLobbyManager.consumeFakeRoom(msg.roomId);
          if (botName) {
            const roomId = generateRoomId();
            const room = new GameRoom(roomId, "Public Match", ws, false, "casual", true);
            ensureUniqueJoinCode(room);
            room.onEnded = returnToLobby;
            room.onStarted = onMatchStarted;
            rooms.set(roomId, room);
            lobbySockets.delete(ws);
            const playerElo = getCasualElo(ws.data.username || "");
            const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
            room.addBot(difficulty, botName);
            broadcastLobby();
            return;
          }
        }

        const room = rooms.get(msg.roomId);
        if (!room) {
          ws.send(JSON.stringify({ type: "error", message: "Room not found" }));
          return;
        }
        if (!room.isWaiting()) {
          ws.send(JSON.stringify({ type: "error", message: "Room is full or already started" }));
          return;
        }
        if (room.mode === "ranked" && !ws.data.walletVerified) {
          ws.send(JSON.stringify({ type: "error", message: "Verified wallet required for ranked" }));
          return;
        }

        // Cancel bot auto-join timer if a human is joining
        botLobbyManager.cancelWatch(msg.roomId);
        room.addPlayer(ws);
        lobbySockets.delete(ws);
        broadcastLobby();
        return;
      }

      // ── Join by code ───────────────────────────────────────
      if (msg.type === "join_code") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room" }));
          return;
        }

        const code = (msg.code ?? "").trim().toUpperCase();
        if (code.length !== 5) {
          ws.send(JSON.stringify({ type: "error", message: "Invalid join code" }));
          return;
        }

        // Check if code matches a fake bot lobby room
        const fakeByCode = botLobbyManager.findByJoinCode(code);
        if (fakeByCode) {
          const botName = botLobbyManager.consumeFakeRoom(fakeByCode.id);
          if (botName) {
            const roomId = generateRoomId();
            const room = new GameRoom(roomId, "Public Match", ws, false, "casual", true);
            ensureUniqueJoinCode(room);
            room.onEnded = returnToLobby;
            room.onStarted = onMatchStarted;
            rooms.set(roomId, room);
            lobbySockets.delete(ws);
            const playerElo = getCasualElo(ws.data.username || "");
            const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
            room.addBot(difficulty, botName);
            broadcastLobby();
            return;
          }
        }

        const room = findRoomByJoinCode(code);
        if (!room) {
          // Fallback: check tournament codes
          let tournament: TournamentRoom | undefined;
          for (const t of tournaments.values()) {
            if (t.joinCode === code && t.status === "waiting") {
              tournament = t;
              break;
            }
          }
          if (tournament) {
            if (!tournament.addPlayer(ws)) {
              ws.send(JSON.stringify({ type: "error", message: "Tournament is full" }));
              return;
            }
            ws.data.tournamentId = tournament.id;
            lobbySockets.delete(ws);
            return;
          }
          ws.send(JSON.stringify({ type: "error", message: "No room found with that code" }));
          return;
        }

        // Enforce wallet verification for ranked rooms (same as join_room)
        if (room.mode === "ranked" && !ws.data.walletVerified) {
          ws.send(JSON.stringify({ type: "error", message: "Verified wallet required for ranked" }));
          return;
        }

        // Cancel bot auto-join timer if a human is joining
        botLobbyManager.cancelWatch(room.id);
        room.addPlayer(ws);
        lobbySockets.delete(ws);
        broadcastLobby();
        return;
      }

      // ── Quickplay (auto-match) ───────────────────────────
      if (msg.type === "quickplay") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room or tournament" }));
          return;
        }

        const mode: GameMode = msg.mode === "ranked" ? "ranked" : "casual";
        if (mode === "ranked" && !ws.data.walletVerified) {
          ws.send(JSON.stringify({ type: "error", message: "Verified wallet required for ranked" }));
          return;
        }

        // Find first waiting PUBLIC room with matching mode
        let matched = false;
        for (const room of rooms.values()) {
          if (room.isWaiting() && !room.isPrivate && room.mode === mode) {
            botLobbyManager.cancelWatch(room.id);
            room.addPlayer(ws);
            lobbySockets.delete(ws);
            broadcastLobby();
            matched = true;
            break;
          }
        }

        // If no real room matched and casual, try joining a fake bot room instantly
        if (!matched && mode === "casual") {
          const fakeRooms = botLobbyManager.getFakeRooms();
          if (fakeRooms.length > 0) {
            const fake = fakeRooms[Math.floor(Math.random() * fakeRooms.length)]!;
            const botName = botLobbyManager.consumeFakeRoom(fake.id);
            if (botName) {
              const roomId = generateRoomId();
              const room = new GameRoom(roomId, "Quick Play", ws, false, "casual", true);
              ensureUniqueJoinCode(room);
              room.onEnded = returnToLobby;
              room.onStarted = onMatchStarted;
              rooms.set(roomId, room);
              lobbySockets.delete(ws);
              const playerElo = getCasualElo(ws.data.username || "");
              const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
              room.addBot(difficulty, botName);
              broadcastLobby();
              matched = true;
            }
          }
        }

        if (!matched) {
          const roomId = generateRoomId();
          const room = new GameRoom(roomId, "Quick Play", ws, false, mode);
          ensureUniqueJoinCode(room);
          room.onEnded = returnToLobby;
          room.onStarted = onMatchStarted;
          rooms.set(roomId, room);
          lobbySockets.delete(ws);
          broadcastLobby();

          // Auto-add bot after 5s if no human joins (casual only)
          if (mode === "casual") {
            const playerElo = getCasualElo(ws.data.username || "");
            const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
            botLobbyManager.watchHumanRoom(roomId, () => {
              if (room.isWaiting()) room.addBot(difficulty);
            });
          }
        }
        return;
      }

      // ── Create tournament ──────────────────────────────────
      if (msg.type === "create_tournament") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room or tournament" }));
          return;
        }
        let tournamentId: string;
        do {
          tournamentId = crypto.randomUUID().slice(0, 8);
        } while (tournaments.has(tournamentId));
        const config = validateTournamentConfig((msg as { config?: unknown }).config);
        const tournament = new TournamentRoom(tournamentId, ws, config);
        ensureUniqueJoinCode(tournament);
        ws.data.tournamentId = tournamentId;
        tournament.onEnded = (sockets) => {
          for (const s of sockets) {
            s.data.tournamentId = null;
            lobbySockets.add(s);
            sendLobby(s);
          }
          tournaments.delete(tournamentId);
          broadcastLobby();
        };
        tournaments.set(tournamentId, tournament);
        lobbySockets.delete(ws);
        return;
      }

      // ── Start tournament (host only) ─────────────────────────
      if (msg.type === "start_tournament") {
        const tournamentId = ws.data.tournamentId;
        if (!tournamentId) return;
        const tournament = tournaments.get(tournamentId);
        if (!tournament) return;
        if (!tournament.startTournament(ws)) {
          ws.send(JSON.stringify({ type: "error", message: "Cannot start tournament" }));
        }
        return;
      }

      // ── Toggle player/spectator role ──────────────────────────
      if (msg.type === "toggle_role") {
        const tournamentId = ws.data.tournamentId;
        if (!tournamentId) return;
        const tournament = tournaments.get(tournamentId);
        if (!tournament) return;
        tournament.toggleRole(ws);
        return;
      }

      // ── Update tournament config (host only) ──────────────────
      if (msg.type === "update_tournament_config") {
        const tournamentId = ws.data.tournamentId;
        if (!tournamentId) return;
        const tournament = tournaments.get(tournamentId);
        if (!tournament) return;
        const partial = validatePartialTournamentConfig((msg as { config?: unknown }).config);
        if (partial) tournament.updateConfig(ws, partial);
        return;
      }

      // ── Join tournament by code ─────────────────────────────
      if (msg.type === "join_tournament_code") {
        if (ws.data.roomId || ws.data.tournamentId) {
          ws.send(JSON.stringify({ type: "error", message: "Already in a room or tournament" }));
          return;
        }
        const code = (msg.code ?? "").trim().toUpperCase();
        if (code.length !== 5) {
          ws.send(JSON.stringify({ type: "error", message: "Invalid join code" }));
          return;
        }
        let found: TournamentRoom | undefined;
        for (const t of tournaments.values()) {
          if (t.joinCode === code && t.status === "waiting") {
            found = t;
            break;
          }
        }
        if (!found) {
          ws.send(JSON.stringify({ type: "error", message: "No tournament found with that code" }));
          return;
        }
        if (!found.addPlayer(ws)) {
          ws.send(JSON.stringify({ type: "error", message: "Tournament is full" }));
          return;
        }
        ws.data.tournamentId = found.id;
        lobbySockets.delete(ws);
        return;
      }

      // ── Add bot to room ────────────────────────────────────
      if (msg.type === "add_bot") {
        const roomId = ws.data.roomId;
        if (!roomId) return;
        const room = rooms.get(roomId);
        if (room && room.isWaiting() && room.playerCount === 1 && room.mode !== "ranked") {
          botLobbyManager.cancelWatch(roomId);
          if (isBotLevel(msg.difficulty)) {
            room.addBot(BOT_LEVELS[msg.difficulty], undefined, true);
          } else {
            const playerElo = getCasualElo(ws.data.username || "");
            const difficulty = Math.max(0, Math.min(1, (playerElo - 500) / 1000));
            room.addBot(difficulty);
          }
          broadcastLobby();
        }
        return;
      }

      // ── Game input ───────────────────────────────────────
      if (msg.type === "input") {
        // Validate input fields (applies to both regular and tournament games)
        if (typeof msg.buttons !== "number" || !Number.isInteger(msg.buttons) || msg.buttons < 0 || msg.buttons > 0x1f)
          return;
        if (!Number.isFinite(msg.aimX) || !Number.isFinite(msg.aimY)) return;
        msg.aimX = Math.max(-1, Math.min(1, Math.round(msg.aimX)));
        msg.aimY = Math.max(-1, Math.min(1, Math.round(msg.aimY)));

        // Tournament input: route through tournament's active game room
        const tournamentId = ws.data.tournamentId;
        if (tournamentId) {
          const tournament = tournaments.get(tournamentId);
          if (tournament) {
            tournament.handleInput(ws, msg as InputMessage);
          }
          return;
        }
        const roomId = ws.data.roomId;
        if (!roomId) return;
        const playerId = ws.data.playerId;
        if (playerId !== 0 && playerId !== 1) return;
        const room = rooms.get(roomId);
        if (!room) return;
        room.handleInput(playerId, msg);
        return;
      }
    },

    close(ws: ServerWebSocket<SocketData>) {
      allSockets.delete(ws);
      lobbySockets.delete(ws);

      // Clean up spectator references
      for (const room of rooms.values()) {
        room.removeSpectator(ws);
      }

      // Tournament disconnect
      const tournamentId = ws.data.tournamentId;
      if (tournamentId) {
        const tournament = tournaments.get(tournamentId);
        if (tournament) {
          tournament.handleDisconnect(ws);
          if (tournament.participantCount === 0) {
            tournaments.delete(tournamentId);
          }
        }
        ws.data.tournamentId = null;
      }

      const roomId = ws.data.roomId;
      if (roomId) {
        const room = rooms.get(roomId);
        if (room) {
          room.handleDisconnect(ws.data.playerId);
          cleanupRoom(roomId);
        }
      }
    },
  },
});

// Ping lobby sockets every 30s to detect dead connections
setInterval(() => {
  for (const ws of lobbySockets) {
    try {
      ws.ping();
    } catch {
      lobbySockets.delete(ws);
    }
  }
}, 30_000);

// Periodic sweep: clean up waiting rooms with no players.
// Ended rooms are cleaned by cleanupRoom()'s 2-minute timeout.
setInterval(() => {
  for (const [id, room] of rooms) {
    if (room.isWaiting() && room.playerCount === 0) {
      rooms.delete(id);
    }
  }
}, 60_000);

// Extend contract TTLs every 24h (only US server to avoid duplicate txs)
if ((process.env.SERVER_REGION || "us") === "us") {
  // Run once on startup, then every 24 hours
  void extendContractTtls();
  setInterval(() => void extendContractTtls(), 24 * 60 * 60_000);
}

// Daily database backup (all regions)
backupDatabase();
setInterval(() => backupDatabase(), 24 * 60 * 60_000);

// Start bot lobby system
botLobbyManager.start();

// Bot-vs-bot exhibition matches — spawn one every 2-5 minutes
function spawnBotVsBotMatch() {
  const roomId = generateRoomId();
  const bot0Name = randomBotName();
  const bot0Socket = createBotSocket(bot0Name);
  const diff0 = 0.2 + Math.random() * 0.6; // 0.2-0.8
  const diff1 = 0.2 + Math.random() * 0.6;
  const room = new GameRoom(roomId, "Public Match", bot0Socket, false, "casual", true);
  ensureUniqueJoinCode(room);
  room.onEnded = (sockets, winner, rid, roomName, scores, mode) => {
    // Record match history
    const matchId = generateMatchId();
    room.matchRecordId = matchId;
    const record: MatchRecord = {
      id: matchId,
      sessionId: room.sessionId,
      roomName,
      player1: sockets[0]?.data.username || "Bot 1",
      player2: sockets[1]?.data.username || "Bot 2",
      wallet1: "",
      wallet2: "",
      winner,
      scores,
      timestamp: Date.now(),
      proofStatus: "none",
      roomId: rid,
      mode,
      matchStartTime: room.matchStartTime,
    };
    insertMatch(record);
    markBotVsBot(matchId); // Mark before transcript save/prune to ensure correct pruning
    const fullTranscript = room.getFullTranscript();
    saveTranscript(matchId, fullTranscript);
    pruneBotVsBotTranscripts();
    // Release both bot names
    releaseBotName(bot0Name);
    if (room.botName) releaseBotName(room.botName);
    cleanupRoom(rid);
    broadcastLobby();
  };
  room.makeBotVsBot(diff0);
  room.addBot(diff1);
  rooms.set(roomId, room);
  broadcastLobby();
}

const BOT_MATCH_MIN_MS = 2 * 60_000; // 2 minutes
const BOT_MATCH_MAX_MS = 5 * 60_000; // 5 minutes
function scheduleBotVsBotMatch() {
  const delay = BOT_MATCH_MIN_MS + Math.random() * (BOT_MATCH_MAX_MS - BOT_MATCH_MIN_MS);
  setTimeout(() => {
    spawnBotVsBotMatch();
    scheduleBotVsBotMatch();
  }, delay);
}
scheduleBotVsBotMatch();

log.info("Server running", { port: server.port });
