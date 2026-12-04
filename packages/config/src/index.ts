/** Single source of truth for values shared by client and server. No logic, no dependencies. */

export const STELLAR = {
  rpcUrl: "https://soroban-testnet.stellar.org",
  passphrase: "Test SDF Network ; September 2015",
  gameHub: "CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG",
  /** RISC Zero guest pinned in the deployed contract. Update together with set_image_id. */
  guestImageId: "5235834f94a2adbcd4d912d1e114baf2ea0a5788e85831adc6770f583deef7da",
  verifier: "CDUDXCLMNE7Q4BZJLLB3KACFOS55SS55GSQW2UYHDUXTJKZUDDAJYCIH",
} as const;

export const BRAND = { name: "Pura Vida Clash", program: "Pura Vida Bootcamp" } as const;

/** Playable animals. The index is the character id sent over the network. */
export const ROSTER = [
  { slug: "perezoso", name: "PEREZOSO", tagline: "Lento solo cuando quiere", taunt: "squeak-low" },
  { slug: "tucan", name: "TUCÁN", tagline: "Pico grande, ego más grande", taunt: "squeak-hot" },
  { slug: "pizote", name: "PIZOTE", tagline: "Se lleva hasta tu almuerzo", taunt: "squeak-wob" },
  { slug: "danta", name: "DANTA", tagline: "Tranquila hasta que empuja", taunt: "squeak-pop" },
] as const;

/** Weapon presentation, indexed by the sim's WeaponType. Balance lives in the sim. */
export const ARSENAL = [
  { name: "JOCOTE", sprite: "gun-pistol", role: "Básica" },
  { name: "GALLO PINTO", sprite: "gun-shotgun", role: "Corta distancia" },
  { name: "CERBATANA", sprite: "gun-sniper", role: "Larga distancia" },
  { name: "ARENAL", sprite: "gun-rocket", role: "Explosiva" },
  { name: "CAFECITO", sprite: "gun-smg", role: "Ráfaga" },
] as const;

/** Look of each arena, same order as MAP_POOL in @puravidaclash/sim. tiles = terrain set (0-2). */
export const STAGES = [
  { name: "Volcán Arenal", bg: "stage-volcano", tiles: 0 },
  { name: "Monteverde", bg: "stage-forest", tiles: 2 },
  { name: "Puentes Colgantes", bg: "stage-bridges", tiles: 0 },
  { name: "Tamarindo", bg: "stage-beach", tiles: 1 },
  { name: "Cahuita", bg: "stage-reef", tiles: 2 },
  { name: "Chirripó", bg: "stage-summit", tiles: 0 },
  { name: "Catarata del Toro", bg: "stage-falls", tiles: 1 },
  { name: "Mercado Central", bg: "stage-market", tiles: 2 },
] as const;
