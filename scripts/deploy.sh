#!/usr/bin/env bash
# Build, deploy and initialize YOUR Pura Vida Clash contract on Stellar testnet.
#   stellar keys generate puravidaclash --network testnet --fund
#   STELLAR_SOURCE=puravidaclash ./scripts/deploy.sh
# The source key becomes the contract admin: the game server signs with it
# (STELLAR_ADMIN_SECRET) to open and close every match on-chain.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="${STELLAR_SOURCE:-default}"
GAME_HUB="${GAME_HUB_CONTRACT:-CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG}"

echo "[1/3] Building contract"
(cd "$ROOT/contracts/puravidaclash" && stellar contract build)

echo "[2/3] Deploying"
CONTRACT_ID=$(stellar contract deploy \
  --wasm "$ROOT/contracts/puravidaclash/target/wasm32v1-none/release/puravidaclash_contract.wasm" \
  --source "$SOURCE" --network testnet)

echo "[3/3] Initializing"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network testnet -- initialize \
  --admin "$(stellar keys address "$SOURCE")" --game_hub "$GAME_HUB"

printf '\nAdd to .env:\nPURAVIDACLASH_CONTRACT=%s\nVITE_PURAVIDACLASH_CONTRACT=%s\n' "$CONTRACT_ID" "$CONTRACT_ID"
