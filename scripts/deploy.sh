#!/usr/bin/env bash
# Build, deploy and initialize YOUR Pura Vida Clash contract on Stellar testnet.
#   stellar keys generate puravidaclash --network testnet --fund
#   STELLAR_SOURCE=puravidaclash ./scripts/deploy.sh
# Needs the RISC Zero toolchain: the guest image ID is pinned in the contract.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SOURCE="${STELLAR_SOURCE:-default}"
GAME_HUB="${GAME_HUB_CONTRACT:-CB4VZAT2U3UC6XFK3N23SKRF2NDCMP3QHJYMCHHFMZO7MRQO6DQ2EMYG}"
VERIFIER="${VERIFIER_CONTRACT:-CDUDXCLMNE7Q4BZJLLB3KACFOS55SS55GSQW2UYHDUXTJKZUDDAJYCIH}"

echo "[1/4] Guest image ID (builds the prover on first run)"
IMAGE_ID=$(cd "$ROOT/services/prover" && cargo run --release -q -p puravidaclash-host -- --image-id)
[[ "$IMAGE_ID" =~ ^[0-9a-f]{64}$ ]] || { echo "Bad image ID: $IMAGE_ID" >&2; exit 1; }
echo "      $IMAGE_ID"

echo "[2/4] Building contract"
(cd "$ROOT/contracts/puravidaclash" && stellar contract build)

echo "[3/4] Deploying"
CONTRACT_ID=$(stellar contract deploy \
  --wasm "$ROOT/contracts/puravidaclash/target/wasm32v1-none/release/puravidaclash_contract.wasm" \
  --source "$SOURCE" --network testnet)

echo "[4/4] Initializing"
stellar contract invoke --id "$CONTRACT_ID" --source "$SOURCE" --network testnet -- initialize \
  --admin "$(stellar keys address "$SOURCE")" --game_hub "$GAME_HUB" \
  --verifier "$VERIFIER" --image_id "$IMAGE_ID"

printf '\nAdd to .env:\nPURAVIDACLASH_CONTRACT=%s\nVITE_PURAVIDACLASH_CONTRACT=%s\n' "$CONTRACT_ID" "$CONTRACT_ID"
