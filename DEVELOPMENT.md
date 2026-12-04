# Development & Testing Guide

## Prerequisites

| Tool | Version | Purpose |
|---|---|---|
| Node.js | 18+ | Runtime (client build tooling) |
| pnpm | 9+ | Monorepo package manager |
| Bun | 1.0+ | Server runtime and test runner |
| Rust | stable | Core simulation (`services/engine/core/`) and contract |
| wasm-pack | 0.12+ | Compile Rust sim to WASM (`services/engine/wasm/`) |
| Stellar CLI | latest | Contract interaction (optional, for on-chain features) |

## Local Setup

### 1. Clone and install dependencies

```bash
git clone <repo-url> && cd puravidaclash
pnpm install
```

### 2. Build WASM simulation

The Rust fixed-point simulation must be compiled to WASM before the server or client can run. This is required after any change to `services/engine/core/` or `services/engine/wasm/`.

```bash
pnpm build:wasm
```

This runs `wasm-pack build --target web` inside `services/engine/wasm/`.

### 3. Configure environment

```bash
cp .env.example .env
```

Edit `.env` with your values. Required for basic local development:

| Variable | Required | Description |
|---|---|---|
| `PORT` | No | Server port (default 3000) |
| `STELLAR_ADMIN_SECRET` | For on-chain records | Admin key of your contract; signs every match record |
| `SOROBAN_RPC_URL` | No | Soroban RPC endpoint (default testnet) |
| `PURAVIDACLASH_CONTRACT` | For on-chain records | Deployed contract address (also `VITE_PURAVIDACLASH_CONTRACT`) |
| `VITE_ACCOUNT_WASM_HASH` | For passkey wallets | Smart Account Kit WASM hash |
| `VITE_WEBAUTHN_VERIFIER` | For passkey wallets | WebAuthn verifier contract |
| `VITE_RELAYER_URL` | For passkey wallets | OZ Channels relayer URL |
| `PINATA_JWT` | For IPFS pinning | Pinata API token |

Without the Stellar variables everything works, but matches are not written on-chain.

### 4. Start the server

```bash
bun services/server/src/index.ts
# or
pnpm start
```

For auto-reload during development:

```bash
pnpm dev:server
# runs: bun --watch src/index.ts
```

The server listens on port 3000 (HTTP + WebSocket). SQLite database is created automatically at `services/server/data/puravidaclash.db`.

### 5. Start the client dev server

```bash
pnpm dev:client
```

This starts Vite at `http://localhost:5173` with HMR. The client connects to the game server WebSocket.

## Project Structure

```
puravidaclash/
  packages/sim/        -- TS game types/constants (legacy sim, types still used for rendering)
  apps/client/         -- Phaser 2D client (Vite + TypeScript)
  services/server/     -- Bun game server (HTTP + WebSocket + SQLite)
  services/engine/
    core/              -- Rust fixed-point simulation (single source of truth)
    wasm/              -- wasm-bindgen wrapper over core
  contracts/puravidaclash/  -- Soroban match registry
```

## Running Tests

### All server tests (TypeScript)

```bash
bun test ./services/server/src/
```

### Sim package tests (TypeScript)

```bash
bun test ./packages/sim
```

### Rust core tests

```bash
cd services/engine && cargo test
```

### Soroban contract tests

```bash
cd contracts/puravidaclash && cargo test
```

### Single test file

```bash
bun test ./services/server/src/db.test.ts
```

## Test Coverage Summary

| Suite | Where | Covers |
|---|---|---|
| Server | `services/server/src/*.test.ts` | Rooms, game loop, bots and their navigation on every arena, tournaments, protocol, database, on-chain status |
| Sim | `packages/sim/__tests__/` | Step logic, physics, replay determinism, PRNG, arenas |
| Client | `apps/client/src/**/*.test.ts` | Formatting and UI helpers |
| Engine | `services/engine/core/src/fp.rs` | Fixed-point sim: movement, weapons, rounds, determinism |
| Contract | `contracts/puravidaclash/src/test.rs` | Casual and ranked records, Game Hub calls, errors, admin auth |

## Available Scripts

| Script | Command | Description |
|---|---|---|
| `pnpm dev:client` | `vite` (in `apps/client/`) | Start client dev server with HMR |
| `pnpm dev:server` | `bun --watch src/index.ts` | Start server with auto-reload |
| `pnpm start` | `bun services/server/src/index.ts` | Start server (no auto-reload) |
| `pnpm build` | Build WASM + client | Full production build |
| `pnpm build:wasm` | `wasm-pack build --target web` | Compile Rust sim to WASM |
| `pnpm test` | `bun test` (sim, server, client) | Run all TypeScript tests |
| `pnpm test:rust` | `cargo test` (engine + contract) | Run all Rust tests |
| `pnpm typecheck` | `tsc` across all packages | Type-check entire project |
| `pnpm lint` | `eslint` | Lint TypeScript sources |
| `pnpm lint:fix` | `eslint --fix` | Lint and auto-fix |
| `pnpm format` | `prettier --write` | Format all TypeScript and JSON |
| `pnpm format:check` | `prettier --check` | Check formatting without writing |

## Deployment

`./scripts/deploy.sh` deploys and initializes your own contract on testnet. `pnpm build && pnpm start` runs the game server, serving the built client.

## Code Style

- **TypeScript**: Strict mode, Bun test runner, ESLint + Prettier
- **Rust**: Fixed-point i32 with 8 fractional bits (256 = 1.0), `step_mut(&mut State)` for zero-copy mutation
- **Test runner**: Bun (`bun:test`) for all TypeScript tests
- **WASM is the source of truth**: The Rust sim in `services/engine/core/` is compiled to WASM for client and server. The TS sim in `packages/sim/` is legacy (types and constants still used, but `step()` is not called).
