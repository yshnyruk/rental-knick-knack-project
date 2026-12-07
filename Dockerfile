# syntax=docker/dockerfile:1.7
# Two images from one build:
#   --target api  Node runtime: runs migrations, then the Fastify API + in-process jobs
#   --target web  Caddy: serves the built React app, proxies /api and /uploads to the API, does HTTPS

ARG NODE_VERSION=26

# ---------- build: install everything, compile server and web ----------
FROM node:${NODE_VERSION}-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund
COPY server server
COPY web web
COPY shared shared
# npm 11 skips install scripts; prisma generate fetches the engines itself.
RUN npx prisma generate --schema server/prisma/schema.prisma \
    && npm run build -w server \
    && npm run build -w web

# ---------- api: production deps only ----------
FROM node:${NODE_VERSION}-bookworm-slim AS api
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates tini \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false \
    PORT=3100 \
    UPLOADS_DIR=/data/uploads \
    TZ=Europe/Kyiv
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev -w server --no-audit --no-fund
COPY server/prisma server/prisma
# Generate the client and download the migrate engine at build time, not at container start.
RUN npx prisma generate --schema server/prisma/schema.prisma \
    && npx prisma version >/dev/null
COPY --from=build /app/server/dist server/dist
COPY deploy/api-entrypoint.sh /usr/local/bin/api-entrypoint
RUN chmod +x /usr/local/bin/api-entrypoint \
    && mkdir -p /data/uploads && chown -R node:node /data /app
USER node
WORKDIR /app/server
EXPOSE 3100
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
    CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
ENTRYPOINT ["/usr/bin/tini", "--", "api-entrypoint"]
CMD ["node", "dist/index.js"]

# ---------- web: Caddy with the static build ----------
FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/web/dist /srv
