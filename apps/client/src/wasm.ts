// Client WASM loader — initializes the puravidaclash-wasm module asynchronously at app startup.
import init, { WasmState, init_panic_hook } from "../../../services/prover/wasm/pkg/puravidaclash_wasm.js";

let initialized = false;

export async function initPuraVidaClashWasm() {
  if (initialized) return;
  await init();
  init_panic_hook();
  initialized = true;
}

export { WasmState };
