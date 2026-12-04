import type { GameMode } from "./net/NetworkManager";

export interface MatchRecord {
  id: string;
  roomName: string;
  player1: string;
  player2: string;
  wallet1?: string;
  wallet2?: string;
  wallet1Verified?: boolean;
  wallet2Verified?: boolean;
  winner: number;
  scores: [number, number];
  timestamp: number;
  /** On-chain record: none (not sent), pending (being written), recorded, failed. */
  chainStatus: "none" | "pending" | "recorded" | "failed";
  roomId: string;
  mode?: GameMode;
  matchStartTime?: number;
  transcriptHash?: string;
  startTxHash?: string;
  finishTxHash?: string;
  contractAddress?: string;
  gameHubAddress?: string;
  transcriptCid?: string;
  sessionId?: number;
  _regionUrl?: string; // client-side: which region server this match came from
  _regionId?: string;
}
