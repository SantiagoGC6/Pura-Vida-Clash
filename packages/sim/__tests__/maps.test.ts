import { describe, expect, test } from "bun:test";
import { STAGES } from "../../config/src/index";
import { ARENA, MAP_POOL, MAX_PLATFORMS } from "../src/map";

const JUMP_REACH = 190; // safe double-jump height
const standsOn = (m: (typeof MAP_POOL)[number], p: { x: number; y: number }) =>
  m.platforms.some((s) => s.y >= p.y + 32 && s.y <= p.y + 64 && p.x >= s.x && p.x <= s.x + s.width);

describe("arena pool", () => {
  test("has one stage per map and keeps the provable arena first", () => {
    expect(STAGES.length).toBe(MAP_POOL.length);
    expect(MAP_POOL[0]).toBe(ARENA);
    expect(new Set(MAP_POOL.map((m) => JSON.stringify(m.platforms))).size).toBe(MAP_POOL.length);
  });

  for (const [i, m] of MAP_POOL.entries()) {
    test(`map ${i} is playable`, () => {
      // The WASM and Rust sims drop platforms past this count: they would be drawn but not solid
      expect(m.platforms.length).toBeLessThanOrEqual(MAX_PLATFORMS);
      for (const p of m.platforms) {
        expect(p.x % 16).toBe(0);
        expect(p.y % 16).toBe(0);
        expect(p.x + p.width).toBeLessThanOrEqual(m.width);
        const below = m.platforms.some((q) => q.y > p.y && q.y - p.y <= JUMP_REACH);
        expect(p.y === 512 || below).toBe(true);
      }
      expect(m.spawnPoints.length).toBe(4);
      expect(m.weaponSpawnPoints.length).toBe(4);
      const inside = (pt: { x: number; y: number }, w: number) =>
        m.platforms.some((p) => pt.x < p.x + p.width && pt.x + w > p.x && pt.y < p.y + p.height && pt.y + 32 > p.y);
      for (const s of m.spawnPoints) expect(inside(s, 24)).toBe(false);
      for (const w of m.weaponSpawnPoints) expect(standsOn(m, w)).toBe(true);
    });
  }
});
