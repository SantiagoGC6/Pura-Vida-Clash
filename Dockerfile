# Game server image for the Vercel "server" service (container runtime).
# The client is a separate Vercel service; this image only runs the Bun API + WebSocket server.
FROM oven/bun:1 AS builder
WORKDIR /app

COPY package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/sim/package.json packages/sim/
COPY packages/config/package.json packages/config/
COPY apps/client/package.json apps/client/
COPY services/server/package.json services/server/
RUN bun install

# ── Runtime ───────────────────────────────────────────────
FROM oven/bun:1
WORKDIR /app
# Runs as root: the container must bind port 80

COPY --from=builder /app/node_modules node_modules
COPY packages/sim packages/sim
COPY packages/config packages/config
COPY services/server services/server
# Prebuilt WASM engine (tracked in git; rebuild with pnpm build:wasm)
COPY services/engine/wasm/pkg services/engine/wasm/pkg

RUN mkdir -p node_modules/@puravidaclash \
  && ln -sfn /app/packages/sim node_modules/@puravidaclash/sim \
  && ln -sfn /app/packages/config node_modules/@puravidaclash/config

# Vercel's container runtime sends traffic to port 80 unless PORT is set in the project
ENV PORT=80
EXPOSE 80
CMD ["bun", "services/server/src/index.ts"]
