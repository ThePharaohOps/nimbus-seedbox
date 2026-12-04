# syntax=docker/dockerfile:1.7
# Image unique du panneau Nimbus : API (Fastify) + interface web (React), sans
# dépendance native, exécutée en utilisateur non privilégié.

ARG NODE_IMAGE=node:26.14.0-alpine3.25

# --- Dépendances complètes (build) ------------------------------------------------
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --no-audit --no-fund

# --- Compilation ------------------------------------------------------------------
FROM deps AS build
COPY server server
COPY web web
RUN npm run build -w web && npm run build -w server

# --- Dépendances de production du serveur uniquement -------------------------------
FROM ${NODE_IMAGE} AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY server/package.json server/
COPY web/package.json web/
RUN npm ci --omit=dev --workspace server --no-audit --no-fund && npm cache clean --force

# --- Image finale -----------------------------------------------------------------
FROM ${NODE_IMAGE} AS runtime
LABEL org.opencontainers.image.title="Nimbus Seedbox" \
      org.opencontainers.image.description="Panneau web sécurisé pour qBittorrent" \
      org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8080 \
    DATA_DIR=/data \
    DOWNLOADS_DIR=/downloads \
    QBT_DOWNLOADS_DIR=/downloads \
    WEB_DIST=/app/web/dist \
    NODE_OPTIONS=--disable-warning=ExperimentalWarning

RUN apk add --no-cache tini \
 && mkdir -p /data /downloads \
 && chown node:node /data /downloads

WORKDIR /app
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/server/dist ./server/dist
COPY --from=build /app/server/package.json ./server/package.json
COPY --from=build /app/web/dist ./web/dist

USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server/dist/index.js"]
