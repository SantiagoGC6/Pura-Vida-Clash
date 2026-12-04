/**
 * Platform navigation graph for bots, built by running the real WASM simulation.
 *
 * For every platform, the bot is placed standing at sampled x positions (at rest and at full
 * run speed) and each movement macro (jump or walk off, optional double jump, direction key
 * pressed late or released early) is simulated with the game's own player physics until it
 * lands. Each landing is an edge, so the graph fits any arena layout without hand tuning.
 * The search runs on the TypeScript mirror of the physics (fast); every edge it keeps is then
 * replayed in the WASM sim, which is what the game runs.
 */
import {
  Button,
  PLAYER_HEIGHT,
  PLAYER_SPEED,
  PLAYER_WIDTH,
  applyGravity,
  applyPlayerInput,
  moveAndCollide,
} from "@puravidaclash/sim";
import type { GameMap, PlayerState } from "@puravidaclash/sim";
import { WasmState } from "../wasm";

export interface Macro {
  dir: -1 | 0 | 1;
  /** Jump on the first tick (false = walk off the edge). */
  jump: boolean;
  /** Tick of the second jump, or -1. */
  jump2: number;
  /** Tick at which the direction key is pressed. */
  start: number;
  /** Tick at which the direction key is released, or -1 to hold it. */
  release: number;
}

export interface NavEdge {
  from: number;
  to: number;
  /** Start x (player's left edge) and the horizontal speed the macro assumes there. */
  sx: number;
  vx0: number;
  macro: Macro;
  /** Ticks from start to landing. */
  ticks: number;
  /** Landing x. */
  lx: number;
}

export interface NavGraph {
  map: GameMap;
  edges: NavEdge[];
  /** Outgoing edges per platform. */
  out: NavEdge[][];
  /** Estimated ticks between platforms (Infinity if unreachable). */
  dist: number[][];
}

const MAX_MACRO_TICKS = 110;
const SAMPLE_STEP = 16;
const JUMP2_TICKS = [-1, 6, 12, 18, 24];
const RELEASE_TICKS = [-1, 8, 16, 26];

export function macroButtons(m: Macro, t: number): number {
  let b = 0;
  if (m.dir !== 0 && t >= m.start && (m.release < 0 || t < m.release)) b |= m.dir < 0 ? Button.Left : Button.Right;
  if ((m.jump && t === 0) || t === m.jump2) b |= Button.Jump;
  return b;
}

/** Index of the platform the player stands on, or -1. */
export function platformUnder(map: GameMap, x: number, y: number, tolerance = 2): number {
  const feet = y + PLAYER_HEIGHT;
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i]!;
    if (Math.abs(feet - p.y) <= tolerance && x + PLAYER_WIDTH > p.x && x < p.x + p.width) return i;
  }
  return -1;
}

/** The platform the player is on, or the first one below them (where they will land). */
export function supportPlatform(map: GameMap, x: number, y: number): number {
  const on = platformUnder(map, x, y, 6);
  if (on >= 0) return on;
  const feet = y + PLAYER_HEIGHT;
  const cx = x + PLAYER_WIDTH / 2;
  let best = -1;
  let bestY = Infinity;
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i]!;
    if (p.y >= feet - 4 && p.y < bestY && cx >= p.x && cx <= p.x + p.width) {
      best = i;
      bestY = p.y;
    }
  }
  return best;
}

function macros(): Macro[] {
  const list: Macro[] = [];
  for (const jump2 of JUMP2_TICKS) list.push({ dir: 0, jump: true, jump2, start: 0, release: -1 });
  for (const dir of [-1, 1] as const) {
    for (const jump2 of JUMP2_TICKS) {
      for (const release of RELEASE_TICKS) list.push({ dir, jump: true, jump2, start: 0, release });
      // Rise first, then drift sideways: reaches platforms right above the start
      for (const start of [10, 20, 30]) list.push({ dir, jump: true, jump2, start, release: -1 });
    }
    // Walk off the edge, optionally jumping once in the air
    for (const jump2 of [-1, 8, 16])
      for (const release of [-1, 10, 20]) list.push({ dir, jump: false, jump2, start: 0, release });
  }
  return list;
}

function standingPlayer(x: number, y: number, vx: number): PlayerState {
  return {
    id: 0,
    x,
    y,
    vx,
    vy: 0,
    facing: 1,
    health: 100,
    lives: 1,
    shootCooldown: 0,
    grounded: true,
    stateFlags: 1,
    respawnTimer: 0,
    weapon: null,
    ammo: 0,
    jumpsLeft: 2,
    wallSliding: false,
    wallDir: 0,
    stompedBy: null,
    stompingOn: null,
    stompShakeProgress: 0,
    stompLastShakeDir: 0,
    stompAutoRunDir: 1,
    stompAutoRunTimer: 0,
    stompCooldown: 0,
    stompDamageTaken: 0,
  };
}

/** Run a macro from a standing start; returns where it lands, or null. */
export function simulateMacro(
  map: GameMap,
  m: Macro,
  sx: number,
  y: number,
  vx0: number,
): { x: number; y: number; ticks: number } | null {
  let p = standingPlayer(sx, y, vx0);
  let prev = { buttons: 0, aimX: 0, aimY: 0 };
  for (let t = 0; t < MAX_MACRO_TICKS; t++) {
    const input = { buttons: macroButtons(m, t), aimX: m.dir, aimY: 0 };
    const wasGrounded = p.grounded;
    const fallSpeed = p.vy;
    p = applyPlayerInput(p, input, prev);
    p = applyGravity(p);
    p = moveAndCollide(p, map, 0, map.width, input.buttons);
    prev = input;
    if (t > 1 && p.grounded && !wasGrounded) {
      // Landing on a corner at the top of the arc is where float and fixed point disagree
      return fallSpeed >= 1 ? { x: p.x, y: p.y, ticks: t + 1 } : null;
    }
    if (t > 40 && p.grounded) return null; // never left the ground
  }
  return null;
}

/** The parts of the WASM sim the builder needs (passed in so tests can load their own copy). */
export interface SimFactory {
  new_warmup(
    seed: number,
    mapJson: string,
  ): {
    export_state(): unknown;
    import_state(state: unknown): void;
    step(a: number, b: number, c: number, d: number, e: number, f: number): void;
    free(): void;
  };
}

interface SimPlayer {
  x: number;
  y: number;
  grounded: boolean;
  [key: string]: unknown;
}

/**
 * Replay each edge in the authoritative WASM sim and keep those that land on the planned
 * platform at the planned tick. The TypeScript mirror differs from it at platform corners
 * (wall slides, edge landings), and the bot must never plan a jump that fails in the game.
 */
function verifyInWasm(map: GameMap, edges: NavEdge[], wasm: SimFactory): NavEdge[] {
  let sim: ReturnType<SimFactory["new_warmup"]>;
  try {
    sim = wasm.new_warmup(1, JSON.stringify(map));
  } catch {
    return edges; // no real sim available (mocked in unit tests)
  }
  const base = sim.export_state() as { players: SimPlayer[]; projectiles: unknown[]; lastButtons: number[] };
  if (!base?.players) {
    sim.free();
    return edges;
  }
  // The second player is parked far away and never respawns
  Object.assign(base.players[1]!, { x: -9999, y: -9999, vx: 0, vy: 0, stateFlags: 0, respawnTimer: 1e9 });
  base.projectiles = [];
  base.lastButtons = [0, 0];
  const ok = edges.filter((e) => {
    const y = map.platforms[e.from]!.y - PLAYER_HEIGHT;
    Object.assign(base.players[0]!, {
      x: e.sx,
      y,
      vx: e.vx0,
      vy: 0,
      grounded: true,
      jumpsLeft: 2,
      stateFlags: 1,
      respawnTimer: 0,
    });
    sim.import_state(base);
    for (let t = 0; t < e.ticks; t++) sim.step(macroButtons(e.macro, t), e.macro.dir, 0, 0, 0, 0);
    const p = (sim.export_state() as { players: SimPlayer[] }).players[0]!;
    return p.grounded && platformUnder(map, p.x, p.y) === e.to;
  });
  sim.free();
  return ok;
}

export function buildNavGraph(map: GameMap, wasm?: SimFactory): NavGraph {
  const n = map.platforms.length;
  const edges: NavEdge[] = [];
  const all = macros();

  for (let from = 0; from < n; from++) {
    const plat = map.platforms[from]!;
    const y = plat.y - PLAYER_HEIGHT;
    const xs: number[] = [];
    for (let x = plat.x; x <= plat.x + plat.width - PLAYER_WIDTH; x += SAMPLE_STEP) xs.push(x);
    xs.push(plat.x + plat.width - PLAYER_WIDTH);
    // Standing half off the edge is allowed and is how gaps get crossed
    xs.push(plat.x - PLAYER_WIDTH / 2, plat.x + plat.width - PLAYER_WIDTH / 2);
    for (const sx of xs) {
      if (sx < 0 || sx + PLAYER_WIDTH > map.width) continue;
      if (platformUnder(map, sx, y) !== from) continue;
      const blocked = map.platforms.some(
        (q, k) =>
          k !== from && sx + PLAYER_WIDTH > q.x && sx < q.x + q.width && y + PLAYER_HEIGHT > q.y && y < q.y + q.height,
      );
      if (blocked) continue;
      for (const m of all) {
        for (const vx0 of m.dir === 0 || m.start > 0 ? [0] : [0, m.dir * PLAYER_SPEED]) {
          const land = simulateMacro(map, m, sx, y, vx0);
          if (!land) continue;
          const to = platformUnder(map, land.x, land.y);
          if (to >= 0 && to !== from) edges.push({ from, to, sx, vx0, macro: m, ticks: land.ticks, lx: land.x });
        }
      }
    }
  }

  // Keep the fastest edge per (from, to, start bucket, speed)
  const best = new Map<string, NavEdge>();
  for (const e of edges) {
    const key = `${e.from}:${e.to}:${Math.round(e.sx / 8)}:${e.vx0}`;
    const cur = best.get(key);
    if (!cur || e.ticks < cur.ticks) best.set(key, e);
  }
  // Keep only edges that still land on the same platform when started a few pixels off,
  // since the bot will not hit the start position exactly
  const kept = [...best.values()].filter((e) => {
    const y = map.platforms[e.from]!.y - PLAYER_HEIGHT;
    for (const off of [-3, 3]) {
      const land = simulateMacro(map, e.macro, e.sx + off, y, e.vx0);
      if (!land || platformUnder(map, land.x, land.y) !== e.to) return false;
    }
    return true;
  });
  const verified = wasm ? verifyInWasm(map, kept, wasm) : kept;
  const out: NavEdge[][] = Array.from({ length: n }, () => []);
  for (const e of verified) out[e.from]!.push(e);

  // Platform-to-platform estimate: edge time plus a short walk between edges
  const dist: number[][] = Array.from({ length: n }, (_, i) =>
    Array.from({ length: n }, (_, j) => (i === j ? 0 : Infinity)),
  );
  for (const e of verified) {
    const walk = Math.min(map.platforms[e.from]!.width / 4, 64) / PLAYER_SPEED;
    dist[e.from]![e.to] = Math.min(dist[e.from]![e.to]!, e.ticks + walk);
  }
  for (let k = 0; k < n; k++)
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const d = dist[i]![k]! + dist[k]![j]!;
        if (d < dist[i]![j]!) dist[i]![j] = d;
      }

  return { map, edges: verified, out, dist };
}

const cache = new Map<string, NavGraph>();

/** Cached per map layout. Building takes a fraction of a second per arena. */
export function getNavGraph(map: GameMap): NavGraph {
  const key = JSON.stringify(map.platforms);
  let g = cache.get(key);
  if (!g) {
    g = buildNavGraph(map, WasmState);
    cache.set(key, g);
  }
  return g;
}
