# NEXA TV Backend - Docker para Fly.io / Railway / Coolify
FROM node:22-alpine

WORKDIR /app

# Dependências de produção apenas
COPY package*.json ./
RUN npm ci --omit=dev

# Código do servidor
COPY server/ ./server/
COPY public/ ./public/

# Variáveis de ambiente com defaults
ENV PORT=8787 \
    NEXA_DATA_DIR=/data \
    STRICT_TLS=0 \
    IPTV_USER_AGENT=IPTVSmartersPro

# Volume persistente para sessões Xtream
VOLUME ["/data"]

EXPOSE 8787

# Health check para auto-healing
HEALTHCHECK --interval=30s --timeout=10s --start-period=10s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:8787/api/health || exit 1

CMD ["node", "server/index.mjs"]