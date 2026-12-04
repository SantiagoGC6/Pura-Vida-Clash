import type { GameScene } from "../scenes/GameScene";
import { session } from "../session";
import { renderMatchDetail } from "./MatchDetailView";
import { fetchMatchHistory, type MatchHistoryCallbacks, type TranscriptResponse } from "./MatchHistoryPanel";
import { getConnectedAddress, settleMatch } from "../stellar";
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
  matchHistoryList: HTMLElement;
}

export function initMatchActions(deps: MatchActionsDeps) {
  const { getGameScene, lobbyAPI, lobbyStatus, matchDetailOverlay, matchDetailBody, matchHistoryList } = deps;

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

  async function handleSettleMatch(matchId: string, regionUrl?: string) {
    const origin = regionUrl || session.networkManager?.httpOrigin;
    if (!origin) return;
    const addr = getConnectedAddress();
    if (!addr) {
      lobbyStatus.textContent = "Conecta tu wallet para liquidar en Stellar.";
      return;
    }

    const settleBtn = matchHistoryList.querySelector<HTMLButtonElement>(
      `[data-action="settle"][data-match-id="${matchId}"]`,
    );
    if (settleBtn) settleBtn.disabled = true;

    try {
      lobbyStatus.textContent = "Buscando la prueba";
      const proofRes = await fetch(`${origin}/api/matches/${matchId}/proof`);
      if (!proofRes.ok) {
        lobbyStatus.textContent = "La prueba todavía no está lista.";
        return;
      }
      const proof = await proofRes.json();

      lobbyStatus.textContent = "Buscando la partida";
      const detailRes = await fetch(`${origin}/api/matches/${matchId}/detail`);
      if (!detailRes.ok) {
        lobbyStatus.textContent = "No pudimos cargar el detalle.";
        return;
      }
      const detail = await detailRes.json();
      const numericId = detail.sessionId as number;
      if (numericId === null || numericId === undefined) {
        lobbyStatus.textContent = "Esta partida no tiene sesión en Stellar.";
        return;
      }

      lobbyStatus.textContent = "Firmando la transacción";
      const hexToBytes = (hex: string) => {
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < hex.length; i += 2) {
          bytes[i / 2] = parseInt(hex.substring(i, i + 2), 16);
        }
        return bytes;
      };
      const seal = hexToBytes(proof.seal);
      const journal = hexToBytes(proof.journal);

      const txHash = await settleMatch(numericId, seal, journal);

      if (txHash) {
        await fetch(`${origin}/api/matches/${matchId}/settle`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ txHash }),
        });
      }
      lobbyStatus.textContent = "Partida liquidada en Stellar.";
      if (lobbyAPI.getActiveTab() === "history") {
        fetchMatchHistory(matchHistoryList, buildCallbacks());
      }
    } catch (err) {
      lobbyStatus.textContent = `No se pudo liquidar: ${(err as Error).message}`;
    } finally {
      if (settleBtn) settleBtn.disabled = false;
    }
  }

  function buildCallbacks(): MatchHistoryCallbacks {
    return {
      onReplay: (roomId, regionUrl) => startReplay(roomId, regionUrl),
      onDownload: (roomId, regionUrl) => downloadTranscript(roomId, regionUrl),
      onSettle: (matchId, regionUrl) => void handleSettleMatch(matchId, regionUrl),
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

  return { startReplay, downloadTranscript, openMatchDetail, handleSettleMatch, buildCallbacks };
}
