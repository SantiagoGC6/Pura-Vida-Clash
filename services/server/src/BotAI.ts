import type { ServerWebSocket } from "bun";
import type { PlayerInput, GameMap, PlayerState } from "@puravidaclash/sim";
import {
  Button,
  PLAYER_WIDTH,
  PLAYER_HEIGHT,
  applyGravity,
  applyPlayerInput,
  moveAndCollide,
} from "@puravidaclash/sim";
import type { SocketData } from "./GameRoom";
import { getNavGraph, macroButtons, platformUnder, supportPlatform } from "./bot/NavGraph";
import type { NavEdge, NavGraph } from "./bot/NavGraph";

// ── Bot Names ──────────────────────────────────────────────

// Gamer names — leet-speak style, look like chosen usernames
const GAMER_NAMES = [
  "Dr1ft",
  "Fluxx",
  "Puls3",
  "Krypt0",
  "Sc00m",
  "Lurk3r",
  "Myth1c",
  "Nex7",
  "Qu1ck",
  "Bl1tz",
  "Raz3",
  "V3x",
  "W4rp",
  "Cr0ss",
  "N0va",
  "Pyr0",
  "Fr0st",
  "H4ze",
  "0nyx",
  "3ch0",
  "Crux",
  "Ap3x",
  "Gl1tch",
  "Sh4rk",
  "Sw1ft",
  "Pr3y",
  "Z3r0",
  "Gh0st",
  "R1ft",
  "Surj",
  "Sp1k3",
  "Tr1x",
  "Cyph3r",
  "V0lt",
];

// Animals — same list + generation as client guest names (Animal + digits, max 7 chars)
const ANIMALS = [
  "Moose",
  "Fox",
  "Cat",
  "Dog",
  "Lion",
  "Monkey",
  "Zebra",
  "Bear",
  "Wolf",
  "Eagle",
  "Hawk",
  "Otter",
  "Panda",
  "Koala",
  "Raven",
  "Shark",
  "Whale",
  "Tiger",
  "Cobra",
  "Viper",
  "Gecko",
  "Lemur",
  "Bison",
  "Crane",
  "Heron",
  "Finch",
  "Robin",
  "Llama",
  "Goose",
  "Duck",
  "Deer",
  "Frog",
  "Toad",
  "Crab",
  "Crow",
  "Dove",
  "Lynx",
  "Mole",
  "Moth",
  "Wasp",
  "Wren",
  "Swan",
  "Yak",
  "Newt",
  "Puma",
  "Seal",
  "Slug",
  "Mink",
];

const usedBotNames = new Set<string>();

export function randomBotName(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    let name: string;
    if (Math.random() < 0.4) {
      // 40%: gamer name (no digits)
      name = GAMER_NAMES[Math.floor(Math.random() * GAMER_NAMES.length)]!;
    } else {
      // 60%: animal + digits — identical to client generateAnimalName()
      const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)]!;
      const maxDigits = 7 - animal.length;
      const num = Math.floor(Math.random() * Math.pow(10, maxDigits));
      name = `${animal}${num}`;
    }
    if (!usedBotNames.has(name) && name.length <= 7) {
      usedBotNames.add(name);
      return name;
    }
  }
  // Fallback — use timestamp suffix for guaranteed uniqueness
  const ts = Date.now() % 10000;
  const name = `Bot${ts}`;
  usedBotNames.add(name);
  return name;
}

export function releaseBotName(name: string): void {
  usedBotNames.delete(name);
}

// ── Fake Socket ────────────────────────────────────────────

type GameSocket = ServerWebSocket<SocketData>;

export function createBotSocket(botName: string): GameSocket {
  const data: SocketData = {
    roomId: null,
    playerId: -1,
    username: botName,
    walletAddress: "",
    character: Math.floor(Math.random() * 4),
    awayCharacter: -1,
    tournamentId: null,
    msgCount: 0,
    msgResetTime: Date.now(),
  };
  return {
    data,
    send() {},
    ping() {},
  } as unknown as GameSocket;
}

// ── Difficulty ─────────────────────────────────────────────

/** Levels a player can pick. The number is the internal 0..1 difficulty. */
export const BOT_LEVELS = { easy: 0.05, normal: 0.45, hard: 0.75, super: 1 } as const;
export type BotLevel = keyof typeof BOT_LEVELS;

export function isBotLevel(v: unknown): v is BotLevel {
  return typeof v === "string" && Object.hasOwn(BOT_LEVELS, v);
}

interface Skill {
  reaction: number; // ticks of delay on what the bot sees of the opponent and of bullets
  dodge: number; // chance to jump over a bullet it sees coming
  hop: number; // chance to hop when the opponent lines up a shot (anticipation)
  aimed: number; // chance to fire, per decision, when lined up
  wild: number; // chance to fire, per decision, when not lined up
  decision: number; // ticks between decisions
  mash: number; // ticks between left/right presses when stomped
  hesitate: number; // chance per decision to stand still for a moment
  lead: number; // how much of the opponent's vertical motion it predicts (0..1)
  dodgeStomp: number; // chance to step away from an opponent falling on its head
}

// Anchors at difficulty 0, 0.35, 0.7 and 1. Values in between are interpolated.
const ANCHORS: Skill[] = [
  {
    reaction: 20,
    dodge: 0.08,
    hop: 0,
    aimed: 0.35,
    wild: 0.08,
    decision: 16,
    mash: 12,
    hesitate: 0.3,
    lead: 0,
    dodgeStomp: 0.1,
  },
  {
    reaction: 13,
    dodge: 0.35,
    hop: 0.1,
    aimed: 0.65,
    wild: 0.04,
    decision: 10,
    mash: 7,
    hesitate: 0.12,
    lead: 0.3,
    dodgeStomp: 0.4,
  },
  {
    reaction: 8,
    dodge: 0.7,
    hop: 0.4,
    aimed: 0.9,
    wild: 0.01,
    decision: 6,
    mash: 4,
    hesitate: 0.03,
    lead: 0.7,
    dodgeStomp: 0.75,
  },
  { reaction: 4, dodge: 0.95, hop: 0.85, aimed: 1, wild: 0, decision: 3, mash: 3, hesitate: 0, lead: 1, dodgeStomp: 1 },
];

export function skillFor(level: number): Skill {
  const d = Math.max(0, Math.min(1, level));
  const stops = [0, 0.35, 0.7, 1];
  let i = 0;
  while (i < stops.length - 2 && d > stops[i + 1]!) i++;
  const t = (d - stops[i]!) / (stops[i + 1]! - stops[i]!);
  const a = ANCHORS[i]!;
  const b = ANCHORS[i + 1]!;
  const out = {} as Skill;
  for (const k of Object.keys(a) as (keyof Skill)[]) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

// ── Bot State ──────────────────────────────────────────────

interface Plan {
  edge: NavEdge;
  phase: "setup" | "run" | "air";
  t: number;
  age: number;
}

export interface BotState {
  difficulty: number;
  skill: Skill;
  shouldTaunt: boolean;
  tauntOn: boolean;
  tauntTimer: number;
  tauntBudget: number; // total ticks of taunting remaining
  tauntMove: boolean; // whether to move while taunting
  history: ExportedState[]; // recent states, for reaction delay
  plan: Plan | null;
  goalKey: string;
  goalX?: number;
  nextDecision: number;
  shooting: boolean;
  idleUntil: number;
  mashDir: number;
  mashTimer: number;
  prevButtons: number;
  dodgeRolls: Map<number, boolean>;
  hopRollTick: number;
  stuckTicks: number;
  lastX: number;
}

export function createBotState(difficulty: number = 0.3): BotState {
  return {
    difficulty,
    skill: skillFor(difficulty),
    shouldTaunt: false,
    tauntOn: false,
    tauntTimer: 0,
    tauntBudget: -1,
    tauntMove: Math.random() < 0.5,
    history: [],
    plan: null,
    goalKey: "",
    nextDecision: 0,
    shooting: false,
    idleUntil: 0,
    mashDir: 1,
    mashTimer: 0,
    prevButtons: 0,
    dodgeRolls: new Map(),
    hopRollTick: 0,
    stuckTicks: 0,
    lastX: -1,
  };
}

// ── Exported sim state (WASM export_state) ─────────────────
//
// The WASM export uses -1 for "none" in weapon/stompedBy/stompingOn; the protocol types say
// null. Both are accepted and normalized to -1. Aim is -1, 0 or 1.

interface ExportedPlayer {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: number;
  grounded: boolean;
  wallSliding: boolean;
  wallDir?: number;
  weapon: number | null;
  ammo: number;
  shootCooldown: number;
  stateFlags: number;
  stompedBy: number | null;
  stompingOn: number | null;
  stompCooldown: number;
  respawnTimer: number;
  jumpsLeft: number;
}

interface ExportedProjectile {
  id: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  ownerId: number;
  weapon?: number | null;
}

interface Player extends ExportedPlayer {
  weapon: number;
  stompedBy: number;
  stompingOn: number;
}

const orNone = (v: number | null | undefined) => (v === null || v === undefined ? -1 : v);

function normalize(p: ExportedPlayer): Player {
  return { ...p, weapon: orNone(p.weapon), stompedBy: orNone(p.stompedBy), stompingOn: orNone(p.stompingOn) };
}

interface ExportedPickup {
  x: number;
  y: number;
  respawnTimer: number;
}

interface ExportedState {
  tick: number;
  players: ExportedPlayer[];
  projectiles: ExportedProjectile[];
  weaponPickups: ExportedPickup[];
  arenaLeft: number;
  arenaRight: number;
}

const ALIVE_FLAG = 1;
const HALF_W = PLAYER_WIDTH / 2;
const DECEL = 0.6;

/** Preferred and maximum horizontal range per weapon (index = WeaponType). */
const RANGE: { want: number; max: number }[] = [
  { want: 170, max: 650 }, // pistol
  { want: 70, max: 280 }, // shotgun
  { want: 380, max: 1500 }, // sniper
  { want: 220, max: 760 }, // rocket
  { want: 140, max: 500 }, // smg
];

const alive = (p: ExportedPlayer) => !!(p.stateFlags & ALIVE_FLAG) && p.respawnTimer <= 0;

/** A bullet fired by `from` travels at y + 16; does a platform block it before `toX`? */
function lineOfFire(map: GameMap, from: ExportedPlayer, toX: number): boolean {
  const y = from.y + PLAYER_HEIGHT / 2;
  const x0 = Math.min(from.x + HALF_W, toX);
  const x1 = Math.max(from.x + HALF_W, toX);
  for (const p of map.platforms) {
    if (y >= p.y - 4 && y <= p.y + p.height && p.x <= x1 && p.x + p.width >= x0) return false;
  }
  return true;
}

function clampX(x: number, s: ExportedState): number {
  return Math.max(s.arenaLeft + 8, Math.min(s.arenaRight - PLAYER_WIDTH - 8, x));
}

/** Buttons to move toward x and stop there without overshooting. */
function walkTo(bot: ExportedPlayer, x: number, tolerance = 3): number {
  const dx = x - bot.x;
  const stopping = (bot.vx * bot.vx) / (2 * DECEL);
  if (Math.abs(dx) <= tolerance) return 0;
  if (Math.sign(dx) === Math.sign(bot.vx) && Math.abs(dx) <= stopping) return 0;
  return dx < 0 ? Button.Left : Button.Right;
}

interface Goal {
  plat: number;
  x: number;
  key: string;
}

function chooseEdge(g: NavGraph, bot: ExportedPlayer, cur: number, goal: Goal, s: ExportedState): NavEdge | null {
  const map = g.map;
  let best: NavEdge | null = null;
  let bestCost = Infinity;
  const lo = s.arenaLeft;
  const hi = s.arenaRight - PLAYER_WIDTH;
  for (const e of g.out[cur]!) {
    if (e.sx < lo || e.sx > hi || e.lx < lo || e.lx > hi) continue;
    const rest = g.dist[e.to]![goal.plat]!;
    if (!isFinite(rest)) continue;
    let walkFrom = Math.abs(bot.x - e.sx);
    if (e.vx0 !== 0) {
      // Needs a run-up on the same platform
      const back = e.sx - Math.sign(e.vx0) * 28;
      if (back < lo || back > hi || platformUnder(map, back, bot.y, 6) !== cur) continue;
      walkFrom = Math.abs(bot.x - back) + 28;
    }
    const tail = e.to === goal.plat ? Math.abs(e.lx - goal.x) / 4 : 0;
    const cost = walkFrom / 4 + e.ticks + rest + tail;
    if (cost < bestCost) {
      bestCost = cost;
      best = e;
    }
  }
  return best;
}

/** Ticks to reach a point, for comparing goals. */
function travelCost(g: NavGraph, bot: ExportedPlayer, cur: number, plat: number, x: number): number {
  if (cur < 0 || plat < 0) return Math.abs(bot.x - x) / 4 + 60;
  if (cur === plat) return Math.abs(bot.x - x) / 4;
  // Walk to the best first jump, then the graph estimate, then walk to the spot
  let best = Infinity;
  for (const e of g.out[cur]!) {
    const rest = g.dist[e.to]![plat]!;
    if (!isFinite(rest)) continue;
    const tail = e.to === plat ? Math.abs(e.lx - x) / 4 : 0;
    best = Math.min(best, Math.abs(bot.x - e.sx) / 4 + e.ticks + rest + tail);
  }
  return best;
}

function pickGoal(g: NavGraph, bot: Player, opp: Player, cur: number, s: ExportedState, armed: boolean): Goal {
  const map = g.map;
  const oppAlive = alive(opp);
  const oppPlat = supportPlatform(map, opp.x, opp.y);

  if (!armed) {
    // Nearest weapon, counting the wait for ones still respawning
    let best: Goal | null = null;
    let bestCost = Infinity;
    for (const [i, pk] of s.weaponPickups.entries()) {
      const px = pk.x - HALF_W;
      const plat = supportPlatform(map, px, pk.y - PLAYER_HEIGHT / 2);
      const cost = Math.max(travelCost(g, bot, cur, plat, px), pk.respawnTimer);
      if (plat >= 0 && cost < bestCost) {
        bestCost = cost;
        best = { plat, x: clampX(px, s), key: `pk${i}` };
      }
    }
    // An unarmed opponent nearby is worth jumping on instead
    const oppArmed = opp.weapon >= 0 && opp.ammo > 0;
    if (oppAlive && !oppArmed && oppPlat >= 0 && travelCost(g, bot, cur, oppPlat, opp.x) < bestCost * 0.6)
      return { plat: oppPlat, x: clampX(opp.x, s), key: `stomp${oppPlat}` };
    if (best) return best;
  }

  if (!oppAlive || oppPlat < 0) return { plat: cur >= 0 ? cur : 0, x: clampX(bot.x, s), key: "hold" };

  // Armed: get level with the opponent at a good distance, on whichever side is closer
  const want = RANGE[bot.weapon]?.want ?? 170;
  const oppY = map.platforms[oppPlat]!.y;
  let best: Goal | null = null;
  let bestCost = Infinity;
  for (let i = 0; i < map.platforms.length; i++) {
    const p = map.platforms[i]!;
    if (Math.abs(p.y - oppY) > 8) continue;
    for (const side of [-1, 1]) {
      const x = clampX(opp.x + side * want, s);
      const fx = Math.max(p.x, Math.min(p.x + p.width - PLAYER_WIDTH, x));
      if (Math.abs(fx - x) > want * 0.6) continue;
      const cost = travelCost(g, bot, cur, i, fx) + (i === oppPlat ? 0 : 10);
      if (cost < bestCost) {
        bestCost = cost;
        best = { plat: i, x: fx, key: `lvl${i}:${side}` };
      }
    }
  }
  return best ?? { plat: oppPlat, x: clampX(opp.x, s), key: `chase${oppPlat}` };
}

// ── Bot Think ──────────────────────────────────────────────

export function botThink(botId: number, state: ExportedState, map: GameMap, bs: BotState): PlayerInput {
  const input = think(botId, state, map, bs);
  bs.prevButtons = input.buttons;
  return input;
}

function think(botId: number, state: ExportedState, map: GameMap, bs: BotState): PlayerInput {
  const sk = bs.skill;
  bs.history.push(state);
  if (bs.history.length > 32) bs.history.shift();
  // What the bot "sees" of the world lags by its reaction time; its own body does not
  const seen = bs.history[Math.max(0, bs.history.length - 1 - Math.round(sk.reaction))]!;
  const bot = normalize(state.players[botId]!);
  const opp = normalize(seen.players[1 - botId]!);
  const tick = state.tick;

  if (!alive(bot)) {
    bs.plan = null;
    return { buttons: 0, aimX: 0, aimY: 0 };
  }

  const g = getNavGraph(map);
  const oppAlive = alive(opp);
  const dx = opp.x - bot.x;

  // Taunt while the opponent is down
  if (!alive(state.players[1 - botId]!) && bs.shouldTaunt) return taunt(bs, tick, dx);

  // Stomped: alternate left/right as fast as the level allows
  if (bot.stompedBy >= 0) {
    bs.plan = null;
    if (--bs.mashTimer <= 0) {
      bs.mashDir = -bs.mashDir;
      bs.mashTimer = Math.max(1, Math.round(sk.mash));
    }
    const b = bs.mashDir < 0 ? Button.Left : Button.Right;
    return { buttons: b, aimX: bs.mashDir, aimY: 0 };
  }
  if (bot.stompingOn >= 0) return { buttons: 0, aimX: dx < 0 ? -1 : 1, aimY: 0 };

  const armed = bot.weapon >= 0 && bot.ammo > 0;
  const cur = bot.grounded ? platformUnder(map, bot.x, bot.y, 3) : -1;
  let buttons = 0;
  let wantAim = dx < 0 ? -1 : 1;
  const canJump = !(bs.prevButtons & Button.Jump);

  // ── Threats ──
  // Bullets the bot has had time to notice (they existed `reaction` ticks ago) and decided to dodge
  const seenIds = new Set(seen.projectiles.map((p) => p.id));
  const threats: ExportedProjectile[] = [];
  for (const pr of state.projectiles) {
    if (pr.ownerId === botId || !seenIds.has(pr.id)) continue;
    let roll = bs.dodgeRolls.get(pr.id);
    if (roll === undefined) {
      roll = Math.random() < sk.dodge;
      bs.dodgeRolls.set(pr.id, roll);
    }
    if (roll) threats.push(pr);
  }
  if (bs.dodgeRolls.size > 128) {
    const live = new Set(state.projectiles.map((p) => p.id));
    for (const id of bs.dodgeRolls.keys()) if (!live.has(id)) bs.dodgeRolls.delete(id);
  }
  let evade = 0;
  let hopNow = false;
  const botCx = bot.x + HALF_W;

  // Anticipation: the opponent is lined up, facing us and ready to fire
  const oppArmed = opp.weapon >= 0 && opp.ammo > 0;
  if (
    bot.grounded &&
    oppAlive &&
    oppArmed &&
    opp.shootCooldown <= 2 &&
    Math.abs(opp.y - bot.y) < 20 &&
    Math.sign(opp.facing) === Math.sign(botCx - (opp.x + HALF_W)) &&
    Math.abs(dx) < (RANGE[opp.weapon]?.max ?? 600) &&
    lineOfFire(map, opp, botCx) &&
    tick - bs.hopRollTick > 20
  ) {
    bs.hopRollTick = tick;
    if (Math.random() < sk.hop && bot.shootCooldown > 4) hopNow = true;
  }

  // Opponent falling onto our head
  if (oppAlive && opp.vy > 0 && opp.y + PLAYER_HEIGHT < bot.y && bot.y - opp.y < 110 && Math.abs(dx) < 34) {
    if (Math.random() < sk.dodgeStomp) evade = dx > 0 ? Button.Left : Button.Right;
  }

  // ── Movement plan ──
  if (bs.plan?.phase === "air") {
    const p = bs.plan;
    buttons = macroButtons(p.edge.macro, p.t);
    p.t++;
    if ((bot.grounded && p.t > 2) || p.t > p.edge.ticks + 25) bs.plan = null;
    // Jump bits are only valid if the key was up last tick; the macro guarantees that
    if (bs.plan && p.edge.macro.dir !== 0) wantAim = p.edge.macro.dir;
  } else if (tick < bs.idleUntil) {
    buttons = 0;
  } else {
    if (tick >= bs.nextDecision || (bot.grounded && !bs.plan)) {
      bs.nextDecision = tick + Math.round(sk.decision);
      if (Math.random() < sk.hesitate) {
        bs.idleUntil = tick + 10 + Math.floor(Math.random() * 20);
        bs.plan = null;
        return { buttons: 0, aimX: wantAim, aimY: 0 };
      }
      if (cur >= 0) {
        const goal = pickGoal(g, bot, opp, cur, state, armed);
        if (goal.plat !== cur) {
          const keep = bs.plan && bs.goalKey === goal.key && bs.plan.age < 240;
          if (!keep) {
            const e = chooseEdge(g, bot, cur, goal, state);
            bs.plan = e ? { edge: e, phase: e.vx0 !== 0 ? "setup" : "run", t: 0, age: 0 } : null;
          }
        } else {
          bs.plan = null;
        }
        bs.goalKey = goal.key;
        if (!bs.plan) bs.goalX = goal.x;
      }
    }

    const plan = bs.plan;
    if (plan && cur >= 0 && cur === plan.edge.from) {
      plan.age++;
      const e = plan.edge;
      const dir = Math.sign(e.vx0) || e.macro.dir;
      if (plan.phase === "setup") {
        const back = e.sx - Math.sign(e.vx0) * 28;
        buttons = walkTo(bot, back, 4);
        if (Math.abs(bot.x - back) <= 6 && (buttons === 0 || Math.abs(bot.vx) < 1)) plan.phase = "run";
      } else if (plan.phase === "run") {
        if (e.vx0 !== 0) {
          buttons = dir < 0 ? Button.Left : Button.Right;
          const past = dir * (bot.x - e.sx);
          if (past >= -2 && Math.abs(bot.vx - e.vx0) < 0.5 && canJump) {
            plan.phase = "air";
            buttons = macroButtons(e.macro, 0);
            plan.t = 1;
          } else if (past > 10) {
            bs.plan = null; // overshot without full speed: replan
          }
        } else {
          buttons = walkTo(bot, e.sx, 2);
          if (Math.abs(bot.x - e.sx) <= 3 && Math.abs(bot.vx) <= 0.6 && canJump) {
            plan.phase = "air";
            buttons = macroButtons(e.macro, 0);
            plan.t = 1;
          }
        }
      }
      if (plan.phase === "air" && e.macro.dir !== 0) wantAim = e.macro.dir;
    } else if (plan && cur >= 0 && cur !== plan.edge.from) {
      bs.plan = null;
    }

    if (!bs.plan) {
      const tx = bs.goalX ?? bot.x;
      const sameLevel = oppAlive && Math.abs(opp.y - bot.y) < 20;
      const lined = sameLevel && armed && lineOfFire(map, bot, opp.x + HALF_W);
      const max = RANGE[bot.weapon]?.max ?? 600;
      if (lined && Math.abs(dx) < max) {
        // In a duel: hold ground facing the opponent, close in if out of preferred range
        const want = RANGE[bot.weapon]?.want ?? 170;
        if (Math.abs(dx) > want * 1.4) buttons = dx < 0 ? Button.Left : Button.Right;
      } else if (cur < 0) {
        // Airborne without a plan (knocked or dodging): drift toward the goal or onto the opponent
        const above = oppAlive && bot.y + PLAYER_HEIGHT <= opp.y + 4 && bot.vy > 0 && Math.abs(dx) < 80;
        const target = above ? opp.x : tx;
        if (Math.abs(target - bot.x) > 4) buttons = target < bot.x ? Button.Left : Button.Right;
      } else {
        buttons = walkTo(bot, tx, 4);
      }
    }
  }

  // Evasion overrides walking (not a jump in progress)
  if (bs.plan?.phase !== "air") {
    if (evade) buttons = (buttons & ~(Button.Left | Button.Right)) | evade;
    if (hopNow && canJump) {
      buttons |= Button.Jump;
      bs.plan = null;
    }
    // Wall slide: jump off the wall toward the goal
    if (bot.wallSliding && canJump) buttons |= Button.Jump;
  }

  // Bullets: simulate the next ticks; if the chosen input gets hit, take the safest alternative
  if (threats.length > 0) {
    const plan = bs.plan;
    const planSeq =
      plan?.phase === "air"
        ? (t: number) => macroButtons(plan.edge.macro, plan.t - 1 + t)
        : (t: number) => (t === 0 ? buttons : buttons & ~Button.Jump);
    const hitAt = firstHit(map, bot, bs.prevButtons, planSeq, threats);
    if (hitAt < DODGE_HORIZON) {
      const jumpOk = canJump && (bot.grounded || bot.jumpsLeft > 0);
      let best = -1;
      let bestHit = hitAt;
      for (const c of DODGE_OPTIONS) {
        if (c & Button.Jump && !jumpOk) continue;
        const h = firstHit(map, bot, bs.prevButtons, (t) => (t === 0 ? c : c & ~Button.Jump), threats);
        if (h > bestHit) {
          bestHit = h;
          best = c;
          if (h >= DODGE_HORIZON) break;
        }
      }
      if (best >= 0) {
        buttons = best | (buttons & Button.Shoot);
        bs.plan = null;
      }
    }
  }

  // Stuck on the ground for a while: drop the plan
  if (bot.grounded && Math.abs(bot.x - bs.lastX) < 0.5 && buttons & (Button.Left | Button.Right)) {
    if (++bs.stuckTicks > 30) {
      bs.plan = null;
      bs.stuckTicks = 0;
      if (canJump) buttons |= Button.Jump;
    }
  } else bs.stuckTicks = 0;
  bs.lastX = bot.x;

  // ── Shooting ──
  const moving = buttons & (Button.Left | Button.Right);
  // Aim only sets facing and bullet direction, not movement: armed bots keep it on the opponent
  const aimX = armed && oppAlive ? (dx < 0 ? -1 : 1) : moving ? (buttons & Button.Left ? -1 : 1) : wantAim;
  if (oppAlive && armed && bot.shootCooldown <= 0) {
    const facingOpp = aimX === (dx < 0 ? -1 : 1);
    const max = RANGE[bot.weapon]?.max ?? 600;
    // Where the opponent will be when the bullet arrives (vertical only)
    const speed = [8, 7, 16, 7, 9][bot.weapon] ?? 8;
    const t = Math.abs(dx) / speed;
    const fy = opp.y + opp.vy * t * sk.lead + (opp.grounded ? 0 : 0.25 * t * t * sk.lead);
    const lined = Math.abs(fy - bot.y) < 18 && Math.abs(dx) < max && lineOfFire(map, bot, opp.x + HALF_W);
    if (tick >= bs.nextDecision - 1 || lined !== bs.shooting) {
      bs.shooting = lined ? Math.random() < sk.aimed : Math.random() < sk.wild;
    }
    if (bs.shooting && facingOpp) buttons |= Button.Shoot;
  }

  return { buttons, aimX, aimY: 0 };
}

const DODGE_HORIZON = 24;
// Stay, walk either way, jump in place or to either side
const DODGE_OPTIONS = [
  0,
  Button.Left,
  Button.Right,
  Button.Jump,
  Button.Jump | Button.Left,
  Button.Jump | Button.Right,
];

function toPlayerState(p: ExportedPlayer): PlayerState {
  return {
    id: 0,
    x: p.x,
    y: p.y,
    vx: p.vx,
    vy: p.vy,
    facing: p.facing < 0 ? -1 : 1,
    health: 100,
    lives: 1,
    shootCooldown: 0,
    grounded: p.grounded,
    stateFlags: ALIVE_FLAG,
    respawnTimer: 0,
    weapon: null,
    ammo: 0,
    jumpsLeft: p.jumpsLeft,
    wallSliding: p.wallSliding,
    wallDir: p.wallDir ?? 0,
    stompedBy: null,
    stompingOn: null,
    stompShakeProgress: 0,
    stompLastShakeDir: 0,
    stompAutoRunDir: 1,
    stompAutoRunTimer: 0,
    stompCooldown: 0,
    stompDamageTaken: 0,
  } as PlayerState;
}

/** First tick (0-based) at which a bullet would hit the bot under the given input, or the horizon. */
function firstHit(
  map: GameMap,
  bot: ExportedPlayer,
  prevButtons: number,
  seq: (t: number) => number,
  threats: ExportedProjectile[],
): number {
  let p = toPlayerState(bot);
  let prev = { buttons: prevButtons, aimX: 0, aimY: 0 };
  const bullets = threats.map((b) => ({ x: b.x, y: b.y, vx: b.vx, vy: b.vy, pad: b.weapon === 3 ? 18 : 1, on: true }));
  for (let t = 0; t < DODGE_HORIZON; t++) {
    const input = { buttons: seq(t), aimX: 0, aimY: 0 };
    p = applyPlayerInput(p, input, prev);
    p = applyGravity(p);
    p = moveAndCollide(p, map, 0, map.width, input.buttons);
    prev = input;
    for (const b of bullets) {
      if (!b.on) continue;
      b.x += b.vx;
      b.y += b.vy;
      if (
        b.x >= p.x - b.pad &&
        b.x <= p.x + PLAYER_WIDTH + b.pad &&
        b.y >= p.y - b.pad &&
        b.y <= p.y + PLAYER_HEIGHT + b.pad
      )
        return t;
      for (const q of map.platforms) {
        if (b.x >= q.x && b.x <= q.x + q.width && b.y >= q.y - 4 && b.y <= q.y + q.height) {
          b.on = false;
          break;
        }
      }
    }
  }
  return DODGE_HORIZON;
}

function taunt(bs: BotState, tick: number, dx: number): PlayerInput {
  if (bs.tauntBudget < 0) bs.tauntBudget = (2 + Math.floor(Math.random() * 5)) * 12;
  if (bs.tauntBudget <= 0) {
    const moveDir = Math.floor(tick / 30) % 3;
    const moveBtn = moveDir === 0 ? Button.Left : moveDir === 1 ? Button.Right : 0;
    return { buttons: moveBtn, aimX: moveDir === 0 ? -1 : 1, aimY: 0 };
  }
  bs.tauntBudget--;
  if (bs.tauntTimer <= 0) {
    bs.tauntOn = !bs.tauntOn;
    bs.tauntTimer = 4 + Math.floor(Math.random() * 5);
  }
  bs.tauntTimer--;
  let moveBtn = 0;
  let aimDir = 0;
  if (bs.tauntMove && Math.floor(tick / 15) % 3 === 0) {
    moveBtn = dx > 0 ? Button.Right : Button.Left;
    aimDir = dx > 0 ? 1 : -1;
  }
  return { buttons: (bs.tauntOn ? Button.Taunt : 0) | moveBtn, aimX: aimDir, aimY: 0 };
}
