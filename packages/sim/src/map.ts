import type { GameMap } from "./types";

/** 960×540 arena with ground + 5 floating platforms. Classic layout.
 *  All platform coords snapped to 16px grid for tile-based rendering. */
export const ARENA: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    // Ground (2 tiles tall)
    { x: 0, y: 512, width: 960, height: 32 },
    // Lower platforms
    { x: 128, y: 416, width: 176, height: 16 },
    { x: 672, y: 416, width: 176, height: 16 },
    // Mid platform
    { x: 352, y: 304, width: 256, height: 16 },
    // Upper platforms
    { x: 64, y: 208, width: 144, height: 16 },
    { x: 752, y: 208, width: 144, height: 16 },
  ],
  spawnPoints: [
    { x: 144, y: 480 },
    { x: 832, y: 480 },
    { x: 432, y: 272 },
    { x: 480, y: 176 },
  ],
  weaponSpawnPoints: [
    { x: 192, y: 384 },
    { x: 736, y: 384 },
    { x: 464, y: 272 },
    { x: 464, y: 480 },
  ],
};

/** Vertical tower layout — tall platforms, more jumping. */
export const TOWERS: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    // Ground
    { x: 0, y: 512, width: 960, height: 32 },
    // Left tower
    { x: 64, y: 400, width: 128, height: 16 },
    { x: 80, y: 256, width: 144, height: 16 },
    // Right tower
    { x: 784, y: 400, width: 128, height: 16 },
    { x: 736, y: 256, width: 144, height: 16 },
    // Center bridge
    { x: 304, y: 336, width: 352, height: 16 },
    // Top platform
    { x: 336, y: 144, width: 288, height: 16 },
  ],
  spawnPoints: [
    { x: 112, y: 480 },
    { x: 832, y: 480 },
    { x: 432, y: 304 },
    { x: 448, y: 112 },
  ],
  weaponSpawnPoints: [
    { x: 128, y: 368 },
    { x: 848, y: 368 },
    { x: 480, y: 304 },
    { x: 480, y: 112 },
  ],
};

/** Wide bridges at different heights — long horizontal fights. */
export const BRIDGES: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    // Ground
    { x: 0, y: 512, width: 960, height: 32 },
    // Low bridge
    { x: 240, y: 416, width: 480, height: 16 },
    // Left shelf
    { x: 0, y: 336, width: 240, height: 16 },
    // Right shelf
    { x: 720, y: 336, width: 240, height: 16 },
    // Mid bridge
    { x: 176, y: 240, width: 608, height: 16 },
    // Top platforms
    { x: 64, y: 144, width: 176, height: 16 },
    { x: 720, y: 144, width: 176, height: 16 },
  ],
  spawnPoints: [
    { x: 112, y: 480 },
    { x: 848, y: 480 },
    { x: 368, y: 208 },
    { x: 608, y: 208 },
  ],
  weaponSpawnPoints: [
    { x: 128, y: 304 },
    { x: 848, y: 304 },
    { x: 480, y: 384 },
    { x: 480, y: 208 },
  ],
};

/** Open beach: wide ground, few ledges. */
export const BEACH: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    { x: 0, y: 512, width: 960, height: 32 },
    { x: 48, y: 400, width: 160, height: 16 },
    { x: 752, y: 400, width: 160, height: 16 },
    { x: 400, y: 416, width: 160, height: 16 },
    { x: 256, y: 288, width: 128, height: 16 },
    { x: 576, y: 288, width: 128, height: 16 },
  ],
  spawnPoints: [
    { x: 96, y: 480 },
    { x: 832, y: 480 },
    { x: 304, y: 256 },
    { x: 624, y: 256 },
  ],
  weaponSpawnPoints: [
    { x: 128, y: 368 },
    { x: 832, y: 368 },
    { x: 480, y: 384 },
    { x: 320, y: 256 },
  ],
};

/** Arched reef: ledges that climb toward the center. */
export const REEF: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    { x: 0, y: 512, width: 960, height: 32 },
    { x: 96, y: 432, width: 128, height: 16 },
    { x: 288, y: 352, width: 128, height: 16 },
    { x: 544, y: 352, width: 128, height: 16 },
    { x: 736, y: 432, width: 128, height: 16 },
    { x: 400, y: 240, width: 160, height: 16 },
    { x: 128, y: 256, width: 112, height: 16 },
    { x: 720, y: 256, width: 112, height: 16 },
  ],
  spawnPoints: [
    { x: 48, y: 480 },
    { x: 880, y: 480 },
    { x: 336, y: 320 },
    { x: 592, y: 320 },
  ],
  weaponSpawnPoints: [
    { x: 160, y: 400 },
    { x: 800, y: 400 },
    { x: 480, y: 208 },
    { x: 480, y: 480 },
  ],
};

/** Stepped rock in the middle, ledges on both sides. */
export const SUMMIT: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    { x: 0, y: 512, width: 960, height: 32 },
    { x: 320, y: 464, width: 320, height: 48 },
    { x: 400, y: 416, width: 160, height: 48 },
    { x: 96, y: 384, width: 144, height: 16 },
    { x: 720, y: 384, width: 144, height: 16 },
    { x: 240, y: 272, width: 144, height: 16 },
    { x: 576, y: 272, width: 144, height: 16 },
    { x: 416, y: 160, width: 128, height: 16 },
  ],
  spawnPoints: [
    { x: 96, y: 480 },
    { x: 832, y: 480 },
    { x: 160, y: 352 },
    { x: 784, y: 352 },
  ],
  weaponSpawnPoints: [
    { x: 160, y: 352 },
    { x: 800, y: 352 },
    { x: 480, y: 384 },
    { x: 480, y: 128 },
  ],
};

/** Tall sides with stepping stones between them. */
export const FALLS: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    { x: 0, y: 512, width: 960, height: 32 },
    { x: 0, y: 400, width: 208, height: 16 },
    { x: 752, y: 400, width: 208, height: 16 },
    { x: 272, y: 304, width: 112, height: 16 },
    { x: 576, y: 304, width: 112, height: 16 },
    { x: 0, y: 208, width: 176, height: 16 },
    { x: 784, y: 208, width: 176, height: 16 },
    { x: 384, y: 192, width: 192, height: 16 },
  ],
  spawnPoints: [
    { x: 112, y: 480 },
    { x: 816, y: 480 },
    { x: 96, y: 368 },
    { x: 848, y: 368 },
  ],
  weaponSpawnPoints: [
    { x: 96, y: 368 },
    { x: 864, y: 368 },
    { x: 480, y: 480 },
    { x: 480, y: 160 },
  ],
};

/** Market stalls: many short roofs. */
export const MARKET: GameMap = {
  width: 960,
  height: 540,
  platforms: [
    { x: 0, y: 512, width: 960, height: 32 },
    { x: 80, y: 416, width: 128, height: 16 },
    { x: 416, y: 416, width: 128, height: 16 },
    { x: 752, y: 416, width: 128, height: 16 },
    { x: 192, y: 304, width: 128, height: 16 },
    { x: 416, y: 304, width: 128, height: 16 },
    { x: 640, y: 304, width: 128, height: 16 },
    { x: 304, y: 192, width: 352, height: 16 },
  ],
  spawnPoints: [
    { x: 32, y: 480 },
    { x: 896, y: 480 },
    { x: 240, y: 272 },
    { x: 688, y: 272 },
  ],
  weaponSpawnPoints: [
    { x: 144, y: 384 },
    { x: 816, y: 384 },
    { x: 480, y: 272 },
    { x: 480, y: 160 },
  ],
};

/** The sims (TS, Rust and the ZK guest) hold at most this many platforms: any extra one would
 *  be drawn but not collide. Changing it in Rust changes the guest image ID. */
export const MAX_PLATFORMS = 8;

/** Pool of maps for round rotation. Index 0 is the arena the ZK guest proves, so ranked always
 *  uses it. Indices are stored in replays: append only. Names and art: STAGES in @puravidaclash/config. */
export const MAP_POOL: GameMap[] = [ARENA, TOWERS, BRIDGES, BEACH, REEF, SUMMIT, FALLS, MARKET];
