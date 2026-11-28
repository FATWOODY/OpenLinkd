# OPENLINKD shop API. Build from the repo root:
#   docker build -f shop-api/Dockerfile -t openlinkd-shop:local .
FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=8080 DB_PATH=/data/shop.db CATALOG_PATH=/app/cosmetics.json NEWS_PATH=/app/news.json
COPY shop-api/package.json shop-api/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY shop-api/src ./src
# Build context is the repo root (see compose.yaml). The catalog is generated
# by scripts/openlinkd/gen_cosmetics.py.
COPY resources/public/openlinkd-cosmetics/cosmetics.json ./cosmetics.json
COPY resources/news.json ./news.json
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "src/server.js"]
