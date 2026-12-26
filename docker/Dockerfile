# syntax=docker/dockerfile:1
#
# Einkaufsliste (E2EE-PWA) – Zero-Dependency-Node-App (Node >= 24, node:sqlite)
# Keine npm-Abhängigkeiten vorhanden → kein `npm ci` nötig.
#
# Standalone (aus dem Repo-Root, Build-Kontext ist das Repo-Root):
#   docker build -f docker/Dockerfile -t einkaufsliste .
#   docker run -d --name einkaufsliste -p 3000:3000 -v "$PWD/data:/app/data" einkaufsliste
# Produktiv empfohlen: docker/docker-compose.yml (Node nur intern, nginx davor).

FROM node:24-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    DB_PATH=/app/data/einkaufsliste.sqlite \
    TRUST_PROXY=0

# Nur Laufzeitdateien kopieren (Tests/Config bleiben draussen, siehe .dockerignore im Repo-Root)
COPY --chown=node:node package.json ./
COPY --chown=node:node src ./src
COPY --chown=node:node public ./public

RUN mkdir -p /app/data && chown node:node /app/data

USER node
EXPOSE 3000
VOLUME ["/app/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "src/server.js"]
