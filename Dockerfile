# syntax=docker/dockerfile:1.7
# Image unique du panneau Nimbus : API (Fastify) + interface web (React), sans dépendance
# native, exécutée en utilisateur non privilégié. FFmpeg convertit les vidéos, 7-Zip extrait
# les archives.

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

# --- 7-Zip ------------------------------------------------------------------------
# Binaire officiel (statique) : le paquet d'Alpine ne lit pas le RAR. Docker télécharge
# l'archive de l'architecture visée et en vérifie l'empreinte.
FROM scratch AS sevenzip-amd64
ADD --checksum=sha256:2b539cf067b2ad48e1baa5093dbaa8818b73542d1222a0ffde9dc5f2922ea62e \
    https://github.com/ip7z/7zip/releases/download/26.06/7z2606-linux-x64.tar.xz /7zip.tar.xz

FROM scratch AS sevenzip-arm64
ADD --checksum=sha256:edcc408aacce77da5223728f2eceb5e9f6dc713b8a9df934ad21e2a7f7560627 \
    https://github.com/ip7z/7zip/releases/download/26.06/7z2606-linux-arm64.tar.xz /7zip.tar.xz

FROM sevenzip-${TARGETARCH} AS sevenzip-archive

FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS sevenzip
COPY --from=sevenzip-archive /7zip.tar.xz /tmp/
RUN apk add --no-cache tar xz \
 && mkdir /7zip \
 && tar -xJf /tmp/7zip.tar.xz -C /7zip 7zzs License.txt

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

RUN apk add --no-cache ffmpeg tini \
 && mkdir -p /data /downloads \
 && chown node:node /data /downloads

COPY --from=sevenzip /7zip/7zzs /usr/local/bin/7zz
COPY --from=sevenzip /7zip/License.txt /usr/share/licenses/7zip/License.txt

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
