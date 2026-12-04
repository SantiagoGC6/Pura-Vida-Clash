import type { ServerWebSocket } from "bun";
import type { GameRoom, SocketData } from "./GameRoom";
import type { TournamentRoom } from "./TournamentRoom";

/** In-memory server state shared by the WebSocket and HTTP layers. */
export const rooms = new Map<string, GameRoom>();
export const tournaments = new Map<string, TournamentRoom>();
export const lobbySockets = new Set<ServerWebSocket<SocketData>>();
export const allSockets = new Set<ServerWebSocket<SocketData>>(); // all connected WS clients
