import type { GameScene } from "../scenes/GameScene";
import { session } from "../session";
import { renderMatchDetail } from "./MatchDetailView";
import type { MatchHistoryCallbacks, TranscriptResponse } from "./MatchHistoryPanel";
import { getConnectedAddress } from "../stellar";
import type { MatchRecord } from "../types";

export interface MatchActionsDeps {
  getGameScene: () => GameScene | null;
  lobbyAPI: {
    close(): void;
    setButtons(enabled: boolean): void;
    getActiveTab(): string;
  };
  lobbyStatus: HTMLElement;
  matchDetailOverlay: HTMLElement;
  matchDetailBody: HTMLElement;
}

export function initMatchActions(deps: MatchActionsDeps) {
  const { getGameScene, lobbyAPI, lobbyStatus, matchDetailOverlay, matchDetailBody } = deps;

  function startReplay(roomId: string, regionUrl?: string) {
    const origin = regionUrl || session.networkManager?.httpOrigin;
    if (!origin) return;
    fetch(`${origin}/transcript/${roomId}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data: TranscriptResponse) => {
        lobbyAPI.close();
        const scene = getGameScene();
        if (scene) {
          scene.startMultiRoundReplay(data.rounds, data.usernames, data.characters);
        }
      })
      .catch(() => {
        lobbyStatus.textContent = "No pudimos cargar la repetición.";
      });
  }

  function downloadTranscript(roomId: string, regionUrl?: string) {
    const origin = regionUrl || session.networkManager?.httpOrigin;
    if (!origin) return;
    fetch(`${origin}/transcript/${roomId}`)
      .then((r) => r.json())
      .then((data) => {
        const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `puravidaclash-${roomId}.json`;
        a.click();
        URL.revokeObjectURL(url);
      })
      .catch(() => {
        lobbyStatus.textContent = "No pudimos descargar la partida.";
      });
  }

  function openMatchDetail(matchId: string, regionUrl?: string) {
    const origin = regionUrl || session.networkManager?.httpOrigin;
    if (!origin) return;
    fetch(`${origin}/api/matches/${matchId}/detail`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((m: MatchRecord) => {
        renderMatchDetail(m, matchDetailBody, {
          onReplay: (roomId) => startReplay(roomId),
          onDownload: (roomId) => downloadTranscript(roomId),
          onClose: () => matchDetailOverlay.classList.remove("visible"),
        });
        matchDetailOverlay.classList.add("visible");
      })
      .catch((err) => {
        console.error("[detail] Failed to load match details:", err);
        lobbyStatus.textContent = "No pudimos cargar el detalle.";
      });
  }

  function buildCallbacks(): MatchHistoryCallbacks {
    return {
      onReplay: (roomId, regionUrl) => startReplay(roomId, regionUrl),
      onDownload: (roomId, regionUrl) => downloadTranscript(roomId, regionUrl),
      onDetail: (matchId, regionUrl) => openMatchDetail(matchId, regionUrl),
      onShare: (roomId, region, buttonEl) => {
        void navigator.clipboard.writeText(`${window.location.origin}/?replay=${roomId}&region=${region}`).then(() => {
          buttonEl.textContent = "Copiado";
          setTimeout(() => {
            buttonEl.textContent = "Compartir";
          }, 1500);
        });
      },
      getActiveRegionId: () => session.activeRegionId,
      getConnectedAddress: () => getConnectedAddress(),
    };
  }

  return { startReplay, downloadTranscript, openMatchDetail, buildCallbacks };
}
