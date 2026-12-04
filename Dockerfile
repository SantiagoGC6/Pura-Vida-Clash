FROM oven/bun:1 AS builder
WORKDIR /app

# Copy workspace config + root tsconfig (apps/client/tsconfig.json extends it)
COPY package.json pnpm-lock.yaml tsconfig.base.json ./
COPY packages/sim/package.json packages/sim/
COPY packages/config/package.json packages/config/
COPY apps/client/package.json apps/client/
COPY services/server/package.json services/server/

# Install dependencies (bun can read pnpm-lock.yaml)
RUN bun install

# Copy source
COPY packages/sim packages/sim
COPY packages/config packages/config
COPY apps/client apps/client
COPY services/server services/server

# Copy pre-built WASM pkg (built locally via: cd services/engine/wasm && wasm-pack build --target web)
COPY services/engine/wasm/pkg services/engine/wasm/pkg

# Build client
RUN cd apps/client && bun run build

# ── Production stage ──────────────────────────────────────
FROM oven/bun:1
WORKDIR /app
# /app is created by WORKDIR as root; chown so the `bun` user can mkdir/ln in it.
RUN chown bun:bun /app
# Run as the built-in non-root `bun` user (uid 1000) from the oven/bun image.
USER bun

# Copy the workspace-hoisted node_modules (bun install put everything at /app/node_modules)
COPY --from=builder --chown=bun:bun /app/node_modules node_modules

# Copy sim (pure TS, zero deps)
COPY --from=builder --chown=bun:bun /app/packages/sim packages/sim
COPY --from=builder --chown=bun:bun /app/packages/config packages/config

# Copy server source
COPY --from=builder --chown=bun:bun /app/services/server services/server

# Copy WASM pkg (server loads from services/engine/wasm/pkg/)
COPY --from=builder --chown=bun:bun /app/services/engine/wasm/pkg services/engine/wasm/pkg

# NOTE: vite builds the client directly into ../../services/server/public
# (see apps/client/vite.config.ts), so the COPY of services/server above
# already includes the built client.

# Symlink workspace package (sim has zero npm deps, no install needed)
RUN mkdir -p node_modules/@puravidaclash && ln -sfn /app/packages/sim node_modules/@puravidaclash/sim \
  && ln -sfn /app/packages/config node_modules/@puravidaclash/config

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD bun eval "fetch('http://localhost:3000/api/ping').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["bun", "services/server/src/index.ts"]
