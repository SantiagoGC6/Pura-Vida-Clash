# Architecture

Pura Vida Clash is a competitive 2D multiplayer platform shooter. Every match is recorded on Stellar Soroban.

Core loop: play match online → server opens the match on-chain → server records the transcript → server closes the
match on-chain with the winner, score and transcript hash.

---

## Components

```
packages/sim/           Deterministic game logic (pure TS, no I/O)
apps/client/            Phaser renderer, lobby UI, mobile touch controls, tutorial, wallet connect
  src/input/            InputManager (keyboard + touch), TouchControls (virtual joystick/shoot)
  src/tutorial/         Tutorial system (6-step guided overlay on warmup)
  src/net/              NetworkManager, RegionManager (multi-region ping + lobby merge)
services/server/        Bun WebSocket server — matchmaking, rooms, ELO, bots, on-chain match records
  src/BotAI.ts          Bot AI: four levels (easy, normal, hard, super) on a 0.0–1.0 difficulty scale
  src/bot/NavGraph.ts   Per-arena jump graph, every edge checked against the WASM sim
  src/BotLobbyManager   Fake waiting rooms + auto-join system
  src/GameRoom.ts       Game rooms with adaptive bot difficulty + mercy rounds
  src/onchain.ts        start_match / finish_match for every match
services/engine/
  core/                 Rust sim (fixed-point i32, single source of truth)
  wasm/                 WASM crate — wasm-bindgen wrapper (used by client + server)
contracts/puravidaclash/     Soroban match registry (deployed)
```

---

## Data Flow

```
Browser                          Server                    Blockchain
  │                                │                          │
  ├─ Connect wallet (optional) ───→│                          │
  ├─ Set username ────────────────→│                          │
  ├─ Quick Play / Create Room ────→│                          │
  │                                ├─ Match players (or bot)  │
  │←── matched(playerId, seed) ────┤                          │
  │                                ├─ start_match() ────────→ │ Pura Vida Clash contract
  │                                │                          │   (ranked + 2 wallets → Game Hub start_game)
  │  ┌─ 30-second rounds ───────┐  │                          │
  │  │ Client sends inputs ────→│  │                          │
  │  │ Server runs WASM sim 60Hz│  │                          │
  │  │ Server broadcasts state  │  │                          │
  │  │ Client predicts + renders│  │                          │
  │  └──────────────────────────┘  │                          │
  │                                │                          │
  │←── ended(winner, scores) ──────┤                          │
  │                                ├─ Store transcript        │
  │                                ├─ finish_match(winner,  ─→│ Pura Vida Clash contract
  │                                │   score, transcript_hash)│   (in hub → Game Hub end_game)
  │←── history shows both TXs ─────┤                          │
```

---

## Authority Model

- Server runs authoritative sim at 60Hz
- Clients send inputs, receive state snapshots
- Client-side prediction with rollback reconciliation
- Server records the full input transcript of every round
- "Favor the victim" netcode: hits resolved on server's current state, never rewound
- The server signs every on-chain record with the contract admin key. The record makes results public and auditable:
  anyone can hash the transcript, compare it with `transcript_hash` and replay it with the engine

---

## Timeline Model

- Fixed tick rate: 60Hz (16.67ms per tick)
- All state changes occur per tick — no variable time deltas
- Inputs are bound to tick numbers
- Missing inputs reuse previous tick's input (deterministic rule)
- Rounds last 1800 ticks (30 seconds); ranked is best of 3, casual best of 5

---

## On-Chain Architecture

```
┌──────────────────┐   start_game() (ranked, 2 wallets)   ┌──────────────┐
│ Pura Vida Clash  │ ───────────────────────────────────→ │  Game Hub     │
│ contract         │   end_game()                         │  (Testnet)    │
│ (match registry) │ ───────────────────────────────────→ │               │
└──────────────────┘                                      └──────────────┘
```

| Function | Who | What |
|---|---|---|
| `start_match(session_id, mode, player1, player2, wallet1?, wallet2?, vs_bot)` | admin | Opens the record; casual or ranked |
| `finish_match(session_id, winner, score1, score2, transcript_hash)` | admin | Closes it with the result |
| `cancel_match(session_id)` | admin | Removes a record that never got a result |
| `get_match(session_id)` / `match_count()` | anyone | Read the records |

Records live in persistent storage with a ~30-day TTL that the server extends.

---

## Bot System

The bot system makes the game feel alive by ensuring players always find opponents:

```
BotLobbyManager
  ├─ Maintains 3-5 fake "waiting" rooms in lobby
  ├─ Fake rooms churn with 45-120s TTLs (close + reopen)
  ├─ When human joins fake room → create real GameRoom + add bot
  └─ Watch human-created rooms → add bot after 5s if no human joins

BotAI
  ├─ Levels: easy, normal, hard, super (picked in the lobby) or continuous 0.0–1.0
  ├─ Parameters interpolated: dodgeChance, shootChance, decisionInterval, etc.
  ├─ Platform navigation state machine (approach → jump → land)
  └─ Taunts opponent 50% of rounds won

GameRoom (adaptive difficulty)
  ├─ Mercy round: one of first 2 rounds, difficulty reduced 0.2-0.35
  ├─ Score-based: bot leading → reduce difficulty, trailing → increase
  └─ AFK detection: <5 input changes in 60 ticks → disable mercy
```

Bot difficulty is driven by hidden **casual ELO** (default 800, K=24). Mapping: `difficulty = clamp((elo - 500) / 1000, 0, 1)`.

---

## Audio Architecture

SFX and music are independently controlled:

- **SFX** (sound effects): always on by default, volume via `puravidaclash-sfx-volume`
- **Music** (BGM): off by default, toggled via `puravidaclash-music-muted`
- Top bar shows a musical note icon — toggles music only
- `GameScene.setMusicMuted()` controls BGM; `playSound()`/`playSoundInterrupt()` always play SFX

---

## Mobile Support

Touch devices get virtual controls:

- **Detection**: `"ontouchstart" in window` → `body.touch` class
- **Joystick**: canvas-based, bottom-left, follow-thumb pattern, maps to movement + jump + taunt
- **Shoot button**: fixed bottom-right, touch feedback
- **Integration**: `requestAnimationFrame` loop feeds `InputManager.setTouchState()` — touch buttons OR'd with keyboard

---

## Tutorial

First-time players see a 6-step guided tutorial during warmup:

1. Movement (A/D or joystick) — complete after 30 ticks of movement
2. Jump (W or joystick up) — complete on first jump
3. Weapon pickup — complete on pickup
4. Shoot (SPACE or red button) — complete on first shot
5. Sudden death info — auto-advance 3s
6. Goal info — auto-advance 3s

Tracked via `localStorage("puravidaclash-tutorial-done")`. Skip button available at every step.

---

## Multi-Region Architecture

Three regional servers (US, EU, Asia) operate independently:

- Client `RegionManager` pings all regions, opens parallel lobby WebSocket connections
- Room lists from all regions merged and displayed with region flags
- Home region auto-selected by lowest ping, persisted in localStorage
- Game connections go to a single region at a time
- Wallet verification tokens stored per-region
