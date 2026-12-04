# Game server image for the Vercel "server" service (container runtime).
# The client is a separate Vercel service; this image only runs the Bun API + WebSocket server.
FROM oven/bun:1
WORKDIR /app

COPY package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/sim/package.json packages/sim/
COPY packages/config/package.json packages/config/
COPY apps/client/package.json apps/client/
COPY services/server/package.json services/server/
RUN bun install

COPY packages/sim packages/sim
COPY packages/config packages/config
COPY services/server services/server
# Prebuilt WASM engine (tracked in git; rebuild with pnpm build:wasm)
COPY services/engine/wasm/pkg services/engine/wasm/pkg
# Testnet config shipped in the repo (contract + admin key)
COPY .env .env

# Only /tmp is writable on Vercel: SQLite lives there (lost when the container restarts)
ENV DATA_DIR=/tmp/puravidaclash
# Vercel's container runtime sends traffic to port 80 unless PORT is set in the project
ENV PORT=80
EXPOSE 80
CMD ["bun", "--env-file=.env", "services/server/src/index.ts"]
