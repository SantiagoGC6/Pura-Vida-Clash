import { STELLAR } from "@puravidaclash/config";
import { createLogger } from "./logger";

const log = createLogger("stellar");

// Lazy import — don't crash if @stellar/stellar-sdk isn't installed
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic import has no static types
let StellarSdk: any = null;
try {
  StellarSdk = await import("@stellar/stellar-sdk");
} catch {
  log.warn("@stellar/stellar-sdk not installed, on-chain features disabled");
}

const RPC_URL = process.env.SOROBAN_RPC_URL || STELLAR.rpcUrl;
const NETWORK_PASSPHRASE = STELLAR.passphrase;
export const PURAVIDACLASH_CONTRACT = process.env.PURAVIDACLASH_CONTRACT || STELLAR.contract;
export const GAME_HUB_CONTRACT = process.env.GAME_HUB_CONTRACT || STELLAR.gameHub;
const ADMIN_SECRET = process.env.STELLAR_ADMIN_SECRET;

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic SDK type
function getAdmin(): any | null {
  if (!StellarSdk || !ADMIN_SECRET) return null;
  try {
    return StellarSdk.Keypair.fromSecret(ADMIN_SECRET);
  } catch {
    log.error("Invalid STELLAR_ADMIN_SECRET");
    return null;
  }
}

async function submitTx(
  method: string,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic SDK ScVal args
  args: any[],
): Promise<string | null> {
  const admin = getAdmin();
  if (!admin || !PURAVIDACLASH_CONTRACT) {
    log.warn("No admin key, contract or SDK configured, skipping method", { method });
    return null;
  }

  const server = new StellarSdk.rpc.Server(RPC_URL);
  const account = await server.getAccount(admin.publicKey());
  const contract = new StellarSdk.Contract(PURAVIDACLASH_CONTRACT);

  const tx = new StellarSdk.TransactionBuilder(account, {
    fee: "1000000",
    networkPassphrase: NETWORK_PASSPHRASE,
  })
    .addOperation(contract.call(method, ...args))
    .setTimeout(60)
    .build();

  const simResult = await server.simulateTransaction(tx);
  if (StellarSdk.rpc.Api.isSimulationError(simResult)) {
    throw new Error(`Simulation failed for ${method}: ${simResult.error}`);
  }

  const prepared = StellarSdk.rpc
    .assembleTransaction(
      tx,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- SDK type mismatch
      simResult as any,
    )
    .build();

  prepared.sign(admin);

  const sendResult = await server.sendTransaction(prepared);
  if (sendResult.status === "ERROR") {
    throw new Error(`Transaction send failed for ${method}: ${sendResult.status}`);
  }

  // Wait for confirmation
  let response = await server.getTransaction(sendResult.hash);
  let retries = 0;
  while (response.status === "NOT_FOUND") {
    if (++retries > 60) throw new Error(`Transaction polling timeout for ${method}`);
    await new Promise((r) => setTimeout(r, 1000));
    response = await server.getTransaction(sendResult.hash);
  }

  if (response.status !== "SUCCESS") {
    throw new Error(`Transaction failed for ${method}: ${response.status}`);
  }

  log.info("TX succeeded", { method, txHash: sendResult.hash });
  return sendResult.hash;
}

export interface ChainMatchStart {
  sessionId: number;
  mode: "casual" | "ranked";
  player1: string;
  player2: string;
  /** Stellar addresses; empty for guests and bots */
  wallet1: string;
  wallet2: string;
  vsBot: boolean;
}

/** Soroban `Option<Address>`: void when absent. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- dynamic SDK ScVal
function optionalAddress(addr: string): any {
  const valid = StellarSdk.StrKey.isValidEd25519PublicKey(addr) || StellarSdk.StrKey.isValidContract(addr);
  if (!addr || !valid) {
    return StellarSdk.xdr.ScVal.scvVoid();
  }
  return StellarSdk.nativeToScVal(addr, { type: "address" });
}

/** Names are stored on-chain as Soroban strings; keep them short and printable. */
function chainName(name: string): string {
  return (name || "?").slice(0, 32);
}

/** Open a match on-chain (start_match). Returns the tx hash, or null if disabled or failed. */
export async function startMatchOnChain(m: ChainMatchStart): Promise<string | null> {
  if (!StellarSdk) return null;
  try {
    return await submitTx("start_match", [
      StellarSdk.nativeToScVal(m.sessionId, { type: "u32" }),
      StellarSdk.nativeToScVal(m.mode, { type: "symbol" }),
      StellarSdk.nativeToScVal(chainName(m.player1), { type: "string" }),
      StellarSdk.nativeToScVal(chainName(m.player2), { type: "string" }),
      optionalAddress(m.wallet1),
      optionalAddress(m.wallet2),
      StellarSdk.nativeToScVal(m.vsBot, { type: "bool" }),
    ]);
  } catch (err) {
    log.error("startMatchOnChain failed", { sessionId: m.sessionId, error: (err as Error).message });
    return null;
  }
}

/** Close a match on-chain with its result (finish_match). */
export async function finishMatchOnChain(
  sessionId: number,
  winner: number,
  scores: [number, number],
  transcriptHash: Uint8Array,
): Promise<string | null> {
  if (!StellarSdk) return null;
  try {
    return await submitTx("finish_match", [
      StellarSdk.nativeToScVal(sessionId, { type: "u32" }),
      StellarSdk.nativeToScVal(winner, { type: "u32" }),
      StellarSdk.nativeToScVal(scores[0], { type: "u32" }),
      StellarSdk.nativeToScVal(scores[1], { type: "u32" }),
      StellarSdk.nativeToScVal(Buffer.from(transcriptHash), { type: "bytes" }),
    ]);
  } catch (err) {
    log.error("finishMatchOnChain failed", { sessionId, error: (err as Error).message });
    return null;
  }
}

/** Remove a match that never got a result (abandoned). */
export async function cancelMatchOnChain(sessionId: number): Promise<string | null> {
  if (!StellarSdk) return null;
  try {
    return await submitTx("cancel_match", [StellarSdk.nativeToScVal(sessionId, { type: "u32" })]);
  } catch (err) {
    log.error("cancelMatchOnChain failed", { sessionId, error: (err as Error).message });
    return null;
  }
}

/** Whether on-chain recording is configured (admin key + contract). */
export function onChainEnabled(): boolean {
  return !!StellarSdk && !!ADMIN_SECRET && !!PURAVIDACLASH_CONTRACT;
}

// All contracts whose instance + WASM TTL we keep alive
const CONTRACTS_TO_EXTEND = [PURAVIDACLASH_CONTRACT, GAME_HUB_CONTRACT];

const EXTEND_TTL_LEDGERS = 518_400; // ~30 days

/** Extend instance + WASM code TTL for all deployed contracts. */
export async function extendContractTtls(): Promise<void> {
  const admin = getAdmin();
  if (!admin || !StellarSdk) {
    log.warn("No admin key or SDK, skipping TTL extension");
    return;
  }

  const server = new StellarSdk.rpc.Server(RPC_URL);

  for (const contractId of CONTRACTS_TO_EXTEND) {
    if (!contractId) continue;
    try {
      // Get the contract instance entry to find the WASM hash
      const contractAddress = new StellarSdk.Address(contractId);
      const instanceKey = StellarSdk.xdr.LedgerKey.contractData(
        new StellarSdk.xdr.LedgerKeyContractData({
          contract: contractAddress.toScAddress(),
          key: StellarSdk.xdr.ScVal.scvLedgerKeyContractInstance(),
          durability: StellarSdk.xdr.ContractDataDurability.persistent(),
        }),
      );

      // Build extend footprint TTL operation for the instance
      const account = await server.getAccount(admin.publicKey());
      const tx = new StellarSdk.TransactionBuilder(account, {
        fee: "1000000",
        networkPassphrase: NETWORK_PASSPHRASE,
      })
        .addOperation(
          StellarSdk.Operation.extendFootprintTtl({
            extendTo: EXTEND_TTL_LEDGERS,
          }),
        )
        .setTimeout(60)
        .setSorobanData(new StellarSdk.SorobanDataBuilder().setReadOnly([instanceKey]).build())
        .build();

      const simResult = await server.simulateTransaction(tx);
      if (StellarSdk.rpc.Api.isSimulationError(simResult)) {
        log.error("TTL extend simulation failed", { contract: contractId, error: simResult.error });
        continue;
      }

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const prepared = StellarSdk.rpc.assembleTransaction(tx, simResult as any).build();
      prepared.sign(admin);

      const sendResult = await server.sendTransaction(prepared);
      if (sendResult.status === "ERROR") {
        log.error("TTL extend send failed", { contract: contractId });
        continue;
      }

      // Wait for confirmation
      let response = await server.getTransaction(sendResult.hash);
      let retries = 0;
      while (response.status === "NOT_FOUND") {
        if (++retries > 30) break;
        await new Promise((r) => setTimeout(r, 1000));
        response = await server.getTransaction(sendResult.hash);
      }

      if (response.status === "SUCCESS") {
        log.info("TTL extended", { contract: contractId, txHash: sendResult.hash });
      } else {
        log.error("TTL extend failed", { contract: contractId, status: response.status });
      }
    } catch (err) {
      log.error("TTL extend error", { contract: contractId, error: (err as Error).message });
    }
  }
}
