import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MAP_POOL } from "@puravidaclash/sim";
import { WasmState, initSync } from "../../../engine/wasm/pkg/puravidaclash_wasm.js";
import { buildNavGraph, macroButtons, platformUnder } from "./NavGraph";
import { botThink, createBotState, BOT_LEVELS, isBotLevel, skillFor } from "../BotAI";

// GameRoom.test mocks the WASM module, and Bun patches the mocked exports in place for the
// whole process. These tests need the real sim, so they run in a child process of their own.
const CHILD = process.env.NAV_GRAPH_TEST_CHILD === "1";

if (!CHILD) {
  test("bot navigation and levels (real WASM, separate process)", () => {
    const r = Bun.spawnSync(["bun", "test", import.meta.path], {
      env: { ...process.env, NAV_GRAPH_TEST_CHILD: "1" },
      stdout: "pipe",
      stderr: "pipe",
    });
    const out = r.stderr.toString();
    if (r.exitCode !== 0) console.error(out);
    expect(out).toMatch(/ [1-9][0-9]* pass/);
    expect(out).toMatch(/ 0 fail/);
    expect(r.exitCode).toBe(0);
  }, 120_000);
} else {
  initSync({ module: readFileSync(resolve(import.meta.dir, "../../../engine/wasm/pkg/puravidaclash_wasm_bg.wasm")) });
  runAll();
}

interface P {
  x: number;
  y: number;
  vx: number;
  vy: number;
  grounded: boolean;
  jumpsLeft: number;
  stateFlags: number;
  respawnTimer: number;
  health: number;
  lives: number;
}
interface S {
  players: P[];
  projectiles: unknown[];
  lastButtons: number[];
}

function runAll() {
  describe("bot navigation graph", () => {
    for (const [i, map] of MAP_POOL.entries()) {
      test(`arena ${i}: every platform reaches every other`, () => {
        const g = buildNavGraph(map, WasmState);
        for (const row of g.dist) for (const d of row) expect(Number.isFinite(d)).toBe(true);
      });

      test(`arena ${i}: edges replayed in the WASM sim land where planned`, () => {
        const g = buildNavGraph(map, WasmState);
        const sim = WasmState.new_warmup(1, JSON.stringify(map));
        const base = sim.export_state() as S;
        Object.assign(base.players[1]!, { x: -9999, y: -9999, vx: 0, vy: 0, stateFlags: 0, respawnTimer: 1e9 });
        base.projectiles = [];
        base.lastButtons = [0, 0];
        const sample = g.edges;
        let misses = 0;
        for (const e of sample) {
          const plat = map.platforms[e.from]!;
          Object.assign(base.players[0]!, {
            x: e.sx,
            y: plat.y - 32,
            vx: e.vx0,
            vy: 0,
            grounded: true,
            jumpsLeft: 2,
            stateFlags: 1,
            respawnTimer: 0,
          });
          sim.import_state(base);
          let landed = -1;
          let prevGrounded = true;
          for (let t = 0; t < e.ticks + 2; t++) {
            sim.step(macroButtons(e.macro, t), e.macro.dir, 0, 0, 0, 0);
            const p = (sim.export_state() as S).players[0]!;
            if (t > 1 && p.grounded && !prevGrounded) {
              landed = platformUnder(map, p.x, p.y);
              break;
            }
            prevGrounded = p.grounded;
          }
          if (landed !== e.to) misses++;
        }
        sim.free();
        expect(sample.length).toBeGreaterThan(100);
        expect(misses).toBe(0);
      });
    }
  });

  describe("bot levels", () => {
    test("only the four named levels are accepted", () => {
      for (const l of ["easy", "normal", "hard", "super"]) expect(isBotLevel(l)).toBe(true);
      for (const l of ["toString", "constructor", "", "SUPER", 1, null, undefined]) expect(isBotLevel(l)).toBe(false);
    });

    test("higher levels react faster and dodge more", () => {
      const levels = Object.values(BOT_LEVELS).map(skillFor);
      for (let i = 1; i < levels.length; i++) {
        expect(levels[i]!.reaction).toBeLessThan(levels[i - 1]!.reaction);
        expect(levels[i]!.dodge).toBeGreaterThan(levels[i - 1]!.dodge);
      }
    });

    function duel(map: (typeof MAP_POOL)[number], seed: number, d0: number, d1: number) {
      const w = new WasmState(seed, JSON.stringify(map));
      const a = createBotState(d0);
      const b = createBotState(d1);
      for (let t = 0; t < 3600 && !w.match_over(); t++) {
        const s = w.export_state();
        const i0 = botThink(0, s, map, a);
        const i1 = botThink(1, s, map, b);
        w.step(i0.buttons, i0.aimX, i0.aimY, i1.buttons, i1.aimX, i1.aimY);
      }
      const r = { over: w.match_over(), winner: w.winner() };
      w.free();
      return r;
    }

    test("super beats easy on every arena", () => {
      for (const [i, map] of MAP_POOL.entries()) {
        let wins = 0;
        for (let k = 0; k < 6; k++) {
          const swap = k % 2 === 1;
          const r = swap
            ? duel(map, 100 + k, BOT_LEVELS.easy, BOT_LEVELS.super)
            : duel(map, 100 + k, BOT_LEVELS.super, BOT_LEVELS.easy);
          if (r.winner === (swap ? 1 : 0)) wins++;
        }
        expect({ arena: i, wins: wins >= 5 }).toEqual({ arena: i, wins: true });
      }
    });
  });
}
