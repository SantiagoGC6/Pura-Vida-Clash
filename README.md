# Pura Vida Clash

![Pura Vida Clash](apps/client/public/art/logo.png)

## ¿Qué es?

**Pura Vida Clash es un juego online de duelos 1 contra 1**: dos animales de Costa Rica
(perezoso, tucán, pizote o danta) saltan entre plataformas, recogen armas y se disparan hasta que queda uno. Se juega en el
navegador, contra otra persona o contra un bot.

Lo distinto está en el final de cada partida ranked: en vez de confiar en que el servidor diga
quién ganó, se genera una **prueba de conocimiento cero (ZK)** de que ese ganador sale de
simular la partida con las reglas del juego, y un contrato inteligente en **Stellar** está
diseñado para verificarla antes de aceptar el resultado.

### ¿Por qué ZK y Stellar?

Una partida son miles de pasos de simulación: ejecutarlos dentro de la blockchain sería
inviable. Con ZK se calculan fuera y on-chain solo se verifica una prueba pequeña. Aquí sirve
para **verificar**, no para ocultar información.

| Dónde | Qué ocurre |
|---|---|
| Navegador | Gráficos, controles y predicción local |
| Servidor | Simula la partida, graba los inputs; guarda ELO, historial y torneos |
| RISC Zero | Reproduce la partida y genera la prueba |
| Stellar | Registra la partida, verifica la prueba y anota el ganador |

### Modos

- **Casual**: gratis, sin wallet ni blockchain. Al mejor de 5.
- **Clasificada**: con wallet, prueba ZK y liquidación en Stellar. Al mejor de 3.

No hay apuestas, tokens ni NFT.

### Estado

| Parte | Estado |
|---|---|
| Juego casual y bots | ✅ Funciona |
| Prueba STARK local de dos rondas | ✅ Generada y verificada |
| Contrato en testnet | ✅ Desplegado e inicializado |
| Prueba Groth16 y `settle_match` on-chain | ⏳ Sin probar |
| Ranked con wallet de principio a fin | ⏳ Sin probar |

Contrato (Stellar testnet):
[`CD3JRWQZCJEQMLBHPRD6ARYOFI56H7M27FJEVO5UJETAUC7UPQK3HUBM`](https://stellar.expert/explorer/testnet/contract/CD3JRWQZCJEQMLBHPRD6ARYOFI56H7M27FJEVO5UJETAUC7UPQK3HUBM)

> Derivado de [chickenz](https://github.com/ashfrancis/chickenz), de Ash Francis (MIT).
> Misma jugabilidad y lógica ZK; marca, personajes, armas, gráficos y audio propios.
> Tipografías Geist, Geist Mono y Geist Pixel (OFL, licencia en `apps/client/public/fonts`).
>
> Los nombres internos (`puravidaclash`, carpetas, crates, contrato) se conservan: cambiarlos alteraría
> el image ID del guest que ya está fijado en el contrato desplegado.

## Jugar

Requisitos: Bun, pnpm, Rust, wasm-pack y `rustup target add wasm32-unknown-unknown`.

```bash
pnpm install
pnpm build:wasm
pnpm dev:server   # terminal 1, :3000
pnpm dev:client   # terminal 2, :5173
```

Abre dos pestañas, o crea una sala y pulsa **Jugar contra bot**. WASD/flechas, ratón para apuntar,
Espacio/Shift para disparar. Rondas de 30 s (casual al mejor de 5, ranked al mejor de 3), 1 vida, 100 HP, doble salto, salto de
pared, pisotón y muerte súbita a los 20 s. Primera vez: hay tutorial.

| Arma | Rol (nombre en código) | Daño | Munición |
|---|---|---|---|
| Jocote | Pistol | 20 | 15 |
| Gallo pinto | Shotgun | 12 × 5 | 6 |
| Cerbatana | Sniper | 80 | 3 |
| Arenal | Rocket | 50 + 25 área | 4 |
| Cafecito | SMG | 10 | 40 |

Hay 8 arenas: Volcán Arenal, Monteverde, Puentes Colgantes, Tamarindo, Cahuita, Chirripó, Catarata del Toro y
Mercado Central. En casual y torneos salen al azar y no se repiten dentro de la partida. Clasificada usa siempre Volcán
Arenal, porque es la única arena que conoce el programa ZK.

## Cómo se usa el ZK

1. **Compromiso.** Al empezar, `start_match` guarda `seed_commit = SHA-256(seed)` on-chain.
2. **Partida.** El servidor (60 Hz) graba los inputs de cada tick.
3. **Prueba.** El guest de RISC Zero reproduce las **dos rondas ganadas** con la misma simulación
   Rust en punto fijo que corre, como WASM, en cliente y servidor. Emite un journal de 76 bytes:
   `winner · round_wins[2] · transcript_hash · seed_commit`.
4. **Liquidación.** `settle_match(seal, journal)` verifica el Groth16, exige que el `seed_commit`
   coincida y llama a `end_game` en el Game Hub.

Detalle en [ZK_SETTLEMENT.md](ZK_SETTLEMENT.md) y [TRANSCRIPT.md](TRANSCRIPT.md).

## Probar y desplegar

```bash
curl -L https://risczero.com/install | bash && rzup install
# El host delega en r0vm (lo instala rzup); usa r0vm 3.0.x, igual que el crate
cd services/prover && cargo build --release -p puravidaclash-host
cargo run -q -p puravidaclash-core --example gen-transcript -- match > /tmp/t.json
./target/release/puravidaclash-host /tmp/t.json --local    # STARK local
./target/release/puravidaclash-host /tmp/t.json            # Groth16 (x86_64 + Docker, o Boundless)

stellar keys generate puravidaclash --network testnet --fund
STELLAR_SOURCE=puravidaclash ./scripts/deploy.sh           # desde la raíz; imprime las variables para .env
```

Ranked requiere además `STELLAR_ADMIN_SECRET` y las `VITE_*` de `.env.example`. Sin nada de eso,
el modo casual funciona completo.

## Estructura

| Ruta | Qué es |
|---|---|
| `services/prover/core` | Simulación determinista i32 (fuente de verdad) |
| `services/prover/{wasm,guest,host}` | Build WASM, guest zkVM, prover |
| `contracts/puravidaclash` | Contrato Soroban |
| `packages/config` | Red, contratos, personajes y armas (compartido cliente/servidor) |
| `services/server` | Servidor Bun: WebSocket en `index.ts`, rutas HTTP en `http/`, liquidación en `settlement.ts`, estado en `state.ts` |
| `apps/client` | Cliente Phaser, lobby (`ui/`, `styles/`) y wallet passkey |
| `tools/gen_assets.py` | Genera todos los sprites y el audio |

Tests: `pnpm test`, `cargo test -p puravidaclash-core` (en `services/prover`), `cargo test` (en `contracts/puravidaclash`).

## Límites conocidos (heredados)

- El servidor genera la semilla y graba los inputs: el ZK prueba que la simulación es correcta para
  esos inputs, no que los jugadores los hayan firmado.
- El guest no exige que las dos rondas sean distintas entre sí.
- `start_match` solo lo llama el admin. Ranked usa un único mapa.

## Licencia

MIT. Ver [LICENSE](LICENSE).
