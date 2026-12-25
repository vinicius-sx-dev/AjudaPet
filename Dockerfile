FROM node:24-bookworm-slim

WORKDIR /app

RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY backend/package*.json ./
COPY backend/prisma ./prisma

RUN npm ci --include=dev
RUN npx prisma generate

COPY backend/tsconfig*.json ./
COPY backend/src ./src

RUN npm run build

ENV NODE_ENV=production
ENV PORT=4000

EXPOSE 4000

USER node

HEALTHCHECK --interval=10s --timeout=5s --start-period=60s --retries=6 \
    CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]

CMD ["sh", "-c", "npx prisma migrate deploy && exec node dist/src/server.js"]
