import type { MatchRecord } from "../types";
import {
  escapeHtml,
  truncateAddress,
  chainStatusLabel,
  formatTimestamp,
  formatDuration,
  explorerTxUrl,
  explorerAccountUrl,
  explorerContractUrl,
} from "./format";

function renderDataAvailability(m: MatchRecord): string {
  const rows: string[] = [];
  if (m.transcriptCid) {
    const ipfsUrl = `https://gateway.pinata.cloud/ipfs/${m.transcriptCid}`;
    rows.push(
      `<div class="dpg-row"><span class="dpg-label">Entrada (IPFS)</span><span class="dpg-value"><a href="${ipfsUrl}" target="_blank" rel="noopener">${escapeHtml(m.transcriptCid.slice(0, 16))}...</a></span></div>`,
    );
  }
  if (m.transcriptHash) {
    rows.push(
      `<div class="dpg-row"><span class="dpg-label">Hash del transcript</span><span class="dpg-value" title="${escapeHtml(m.transcriptHash)}">${escapeHtml(m.transcriptHash.slice(0, 16))}...</span></div>`,
    );
  }
  if (rows.length === 0) return "";
  return `
    <div class="detail-section">
      <h3>Disponibilidad de datos</h3>
      <div class="detail-grid">
        ${rows.join("")}
      </div>
    </div>
  `;
}

export interface MatchDetailCallbacks {
  onReplay: (roomId: string) => void;
  onDownload: (roomId: string) => void;
  onClose: () => void;
}

export function renderMatchDetail(m: MatchRecord, container: HTMLElement, callbacks: MatchDetailCallbacks) {
  const winnerName = m.winner === 0 ? m.player1 : m.winner === 1 ? m.player2 : "Draw";
  const modeBadge =
    m.mode === "ranked"
      ? `<span class="mode-badge ranked">Clasificada</span>`
      : `<span class="mode-badge casual">Casual</span>`;

  // Players section
  const renderPlayer = (name: string, wallet: string | undefined, verified: boolean | undefined, isWinner: boolean) => {
    const walletHtml = wallet
      ? `<div class="dp-wallet"><a href="${explorerAccountUrl(wallet)}" target="_blank" rel="noopener">${truncateAddress(wallet)}</a>${verified ? '<span class="dp-verified">&#10003; verified</span>' : ""}</div>`
      : `<div class="dp-wallet" >Sin wallet</div>`;
    return `
      <div class="detail-player${isWinner ? " winner" : ""}">
        <div class="dp-name">${escapeHtml(name)}${isWinner ? '<span class="dp-winner-tag">Ganó</span>' : ""}</div>
        ${walletHtml}
      </div>
    `;
  };

  // Timeline steps
  const steps: string[] = [];
  const addStep = (label: string, ts: number | undefined, extra: string = "", status?: string) => {
    const st = status || (ts ? "done" : "pending");
    const timeStr = ts ? `<span class="tl-time">${formatTimestamp(ts)}</span>` : "";
    steps.push(`<div class="tl-step ${st}"><span class="tl-label">${label}</span>${timeStr}${extra}</div>`);
  };

  addStep("Inicio", m.matchStartTime);

  const txLink = (hash: string) =>
    `<a class="tl-link" href="${explorerTxUrl(hash)}" target="_blank" rel="noopener">Ver TX</a>`;
  addStep(
    "start_match en Stellar",
    m.startTxHash ? m.matchStartTime : undefined,
    m.startTxHash ? txLink(m.startTxHash) : "",
  );

  if (m.timestamp) {
    const duration = m.matchStartTime
      ? `<span class="tl-duration">${formatDuration(m.matchStartTime, m.timestamp)}</span>`
      : "";
    addStep("Final", m.timestamp, duration);
  }

  const chainState = m.finishTxHash ? "done" : m.chainStatus === "pending" ? "active" : "pending";
  addStep(
    "finish_match en Stellar",
    m.finishTxHash ? m.timestamp : undefined,
    `<span class="chain-badge ${m.chainStatus}">${escapeHtml(chainStatusLabel(m.chainStatus))}</span>${m.finishTxHash ? txLink(m.finishTxHash) : ""}`,
    chainState,
  );

  // Contract links section
  let contractsHtml = "";
  if (m.contractAddress) {
    contractsHtml = `
      <div class="detail-section">
        <h3>Contratos</h3>
        <div class="detail-grid">
          <div class="dpg-row"><span class="dpg-label">Juego</span><span class="dpg-value"><a href="${explorerContractUrl(m.contractAddress)}" target="_blank" rel="noopener">${truncateAddress(m.contractAddress)}</a></span></div>
          <div class="dpg-row"><span class="dpg-label">Game Hub</span><span class="dpg-value"><a href="${explorerContractUrl(m.gameHubAddress!)}" target="_blank" rel="noopener">${truncateAddress(m.gameHubAddress!)}</a></span></div>
        </div>
      </div>
    `;
  }

  container.innerHTML = `
    <div class="detail-section">
      <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
        <span class="detail-meta">${escapeHtml(m.id)}</span>
        ${modeBadge}
      </div>
      <div class="card-title">Ganó ${escapeHtml(winnerName)} <span>${m.scores[0]}-${m.scores[1]}</span></div>
    </div>

    <div class="detail-section">
      <h3>Jugadores</h3>
      <div class="detail-players">
        ${renderPlayer(m.player1, m.wallet1, m.wallet1Verified, m.winner === 0)}
        ${renderPlayer(m.player2, m.wallet2, m.wallet2Verified, m.winner === 1)}
      </div>
    </div>

    <div class="detail-section">
      <h3>Línea de tiempo</h3>
      <div class="detail-timeline">
        ${steps.join("")}
      </div>
    </div>

    ${contractsHtml}
    ${renderDataAvailability(m)}

    <div class="detail-actions">
      <button class="btn btn-sm btn-replay-detail" data-room-id="${escapeHtml(m.roomId)}">Ver repetición</button>
      <button class="btn btn-sm btn-download-detail" data-room-id="${escapeHtml(m.roomId)}">Descargar</button>
    </div>
  `;

  // Bind action buttons
  const replayBtn = container.querySelector(".btn-replay-detail");
  if (replayBtn) {
    replayBtn.addEventListener("click", () => {
      callbacks.onClose();
      callbacks.onReplay(m.roomId);
    });
  }
  const downloadBtn = container.querySelector(".btn-download-detail");
  if (downloadBtn) {
    downloadBtn.addEventListener("click", () => {
      callbacks.onDownload(m.roomId);
    });
  }
}
