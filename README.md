# Pura Vida Clash

![Pura Vida Clash](apps/client/public/art/logo.png)

## ¿Qué es?

**Pura Vida Clash es un juego online de duelos 1 contra 1**: dos animales de Costa Rica
(perezoso, tucán, pizote o danta) saltan entre plataformas, recogen armas y se disparan hasta que queda uno. Se juega en el
navegador, contra otra persona o contra un bot con cuatro niveles de dificultad.

**Cada partida queda registrada en Stellar**, también las casuales y las que juegas contra el bot. Cuando empieza, el
servidor la abre en un contrato Soroban. Cuando termina, la cierra con el ganador, el marcador y el hash SHA-256 de la
grabación completa de la partida. Cualquiera puede descargar esa grabación, reproducirla con el motor abierto del juego y
comparar su hash con el que está en la blockchain.

| Dónde | Qué ocurre |
|---|---|
| Navegador | Gráficos, controles y predicción local |
| Servidor | Simula la partida a 60 Hz, graba los inputs; guarda ELO, historial y torneos |
| Stellar | Guarda cada partida: jugadores, marcador, ganador y hash de la grabación |
| Game Hub | Recibe las partidas clasificadas entre dos wallets |

### Modos

- **Casual**: sin wallet. Al mejor de 5. Se registra en Stellar igual.
- **Clasificada**: con wallet passkey y ELO. Al mejor de 3. Además se reporta al Game Hub de Stellar.
- **Contra el bot**: Fácil, Normal, Difícil o Super difícil. También se registra.

No hay apuestas, tokens ni NFT.

Contrato (Stellar testnet):
[`CBWMIUFQV77CEXUUGYEUM6GEH66VIMERAFDJR4BIPPOIYWCHQNPXFGVT`](https://stellar.expert/explorer/testnet/contract/CBWMIUFQV77CEXUUGYEUM6GEH66VIMERAFDJR4BIPPOIYWCHQNPXFGVT)

## Jugar

Requisitos: Bun, pnpm, Rust, wasm-pack y `rustup target add wasm32-unknown-unknown`.

El `.env` está en el repo **a propósito**: al clonar ya trae el contrato y la llave admin de testnet, así que tus partidas
se registran en Stellar sin configurar nada. Es una cuenta de testnet sin fondos reales que no se usa para nada más; no
pongas ahí llaves de mainnet.

```bash
pnpm install
pnpm build:wasm
pnpm dev:server   # terminal 1, :3000
pnpm dev:client   # terminal 2, :5173
```

Abre dos pestañas, o crea una sala, elige la dificultad y pulsa **Jugar contra bot**. WASD/flechas, ratón para apuntar,
Espacio/Shift para disparar. Rondas de 30 s, 1 vida, 100 HP, doble salto, salto de pared, pisotón y muerte súbita a
los 20 s. Primera vez: hay tutorial.

| Arma | Rol (nombre en código) | Daño | Munición |
|---|---|---|---|
| Jocote | Pistol | 20 | 15 |
| Gallo pinto | Shotgun | 12 × 5 | 6 |
| Cerbatana | Sniper | 80 | 3 |
| Arenal | Rocket | 50 + 25 área | 4 |
| Cafecito | SMG | 10 | 40 |

Hay 8 arenas: Volcán Arenal, Monteverde, Puentes Colgantes, Tamarindo, Cahuita, Chirripó, Catarata del Toro y
Mercado Central. En todos los modos salen al azar y no se repiten dentro de la partida.

## Cómo se registra una partida

1. **Inicio.** Al arrancar la partida, el servidor llama `start_match(session_id, modo, jugador1, jugador2, wallets, vs_bot)`.
   Si es clasificada entre dos wallets, el contrato también llama `start_game` en el Game Hub.
2. **Partida.** El servidor graba los inputs de cada tick de cada ronda.
3. **Cierre.** Al terminar llama `finish_match(session_id, ganador, marcador1, marcador2, transcript_hash)`, donde
   `transcript_hash = SHA-256` del JSON que sirve `GET /transcript/:roomId`. Si estaba en el Game Hub, llama `end_game`.
4. **Consulta.** `get_match(session_id)` devuelve el registro y `match_count()` cuántas partidas se cerraron. En el
   historial del juego, cada partida enlaza sus dos transacciones en stellar.expert.

Una partida abandonada sin resultado se cancela on-chain (`cancel_match`). Las exhibiciones bot contra bot del lobby no se
registran.

### Comprobar una partida

1. Lee el registro: `stellar contract invoke --id <CONTRATO> --network testnet --send=no -- get_match --session_id <ID>`.
2. Descarga la grabación y saca su hash: `curl -s <servidor>/transcript/<roomId> | shasum -a 256`. Tiene que ser igual al
   `transcript_hash` del registro.
3. La grabación trae, por ronda, la semilla, la arena (`mapIndex`), el ganador y los inputs de los dos jugadores en cada
   tick (`buttons`, `aim_x`, `aim_y`). Reprodúcela con el motor (`services/engine`) y los ganadores de cada ronda tienen
   que dar el marcador registrado.

## API del servidor

| Ruta | Qué devuelve |
|---|---|
| `GET /api/matches` | Historial reciente |
| `GET /api/matches/:id/status` | Estado on-chain: `none`, `pending`, `recorded` o `failed`, con los hashes de las transacciones |
| `GET /api/matches/:id/detail` | Partida completa, contrato y Game Hub |
| `GET /api/leaderboard` | Tabla de ELO de clasificadas |
| `GET /api/status` | Salas, partidas activas, jugadores conectados y si el registro on-chain está activo |
| `GET /transcript/:roomId` | Grabación de la partida |
| `GET /rooms` | Salas públicas abiertas |
| `/ws` | WebSocket del juego |

## Desplegar tu propio contrato

```bash
stellar keys generate puravidaclash --network testnet --fund
STELLAR_SOURCE=puravidaclash ./scripts/deploy.sh   # compila, despliega e inicializa; imprime las variables para .env
```

Para usar tu propio contrato, reemplaza en `.env` el `PURAVIDACLASH_CONTRACT`, el `VITE_PURAVIDACLASH_CONTRACT` y
`STELLAR_ADMIN_SECRET` (`stellar keys show puravidaclash`). Sin esas variables el juego funciona completo, solo que no
escribe en la blockchain.

## Desplegar en Vercel

`vercel.json` define dos servicios: `server` (contenedor con el `Dockerfile`: API, WebSocket y SQLite) y `client`
(Vite). `/ws`, `/api/*`, `/transcript/*`, `/relayer/*` y `/rooms` van al servidor; todo lo demás, al cliente.

En el proyecto de Vercel define `STELLAR_ADMIN_SECRET`, `VITE_ACCOUNT_WASM_HASH` y `VITE_WEBAUTHN_VERIFIER` (valores en
`.env.example`). El contenedor no guarda disco: si se reinicia, el historial y el ELO del servidor empiezan de cero; lo
registrado en Stellar se mantiene.

Sin Vercel: `pnpm build && pnpm start` levanta el servidor en `:3000` sirviendo también el cliente.

## Estructura

| Ruta | Qué es |
|---|---|
| `services/engine/core` | Simulación determinista en punto fijo i32 (fuente de verdad) |
| `services/engine/wasm` | La misma simulación compilada a WASM para cliente y servidor |
| `contracts/puravidaclash` | Contrato Soroban: registro de partidas |
| `packages/config` | Red, contratos, personajes y armas (compartido cliente/servidor) |
| `services/server` | Servidor Bun: WebSocket en `index.ts`, rutas HTTP en `http/`, registro on-chain en `onchain.ts`, bot en `BotAI.ts` y `bot/` |
| `apps/client` | Cliente Phaser, lobby (`ui/`, `styles/`) y wallet passkey |
| `tools/gen_assets.py` | Genera todos los sprites y el audio |

| Comando | Qué hace |
|---|---|
| `pnpm test` | Pruebas de la simulación, el servidor y el cliente |
| `pnpm test:rust` | Pruebas del motor y del contrato |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Tipos, lint y formato |
| `pnpm build:wasm` | Recompila el motor a WASM (hazlo si tocas `services/engine`) |
| `pnpm build` | WASM + cliente |

## Límites conocidos

- El servidor genera la semilla, graba los inputs y firma los registros: la blockchain guarda lo que el servidor reporta
  y permite auditarlo, pero los jugadores no firman sus inputs.
- Cada registro cuesta una transacción de testnet al admin; en mainnet habría que pagar comisiones por partida.
