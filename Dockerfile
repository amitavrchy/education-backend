# syntax=docker/dockerfile:1
# Production image for the ShikkhaAI API. Build: docker build -t shikkhaai-api .
# Migration image (prisma CLI + migrations): docker build --target migrate -t shikkhaai-migrate .

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
# postinstall runs "prisma generate", which needs the schema and a (dummy) DATABASE_URL.
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm ci

FROM node:24-alpine AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate && npm run build && npm prune --omit=dev

# One-off release step: docker run --rm --env-file .env <image> (runs prisma migrate deploy).
FROM node:24-alpine AS migrate
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json prisma.config.ts ./
COPY prisma ./prisma
CMD ["npx", "prisma", "migrate", "deploy"]

FROM node:24-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
# openssl: Prisma's schema engine (migrate deploy). User "node" (uid 1000) owns the storage volume on the server.
RUN apk add --no-cache openssl && mkdir -p /app/storage && chown node:node /app/storage
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/package.json /app/prisma.config.ts ./
COPY --from=build --chown=node:node /app/prisma ./prisma
USER node
EXPOSE 4000
# Pending migrations are applied on start (prisma is a production dependency), then the API starts.
# An empty database is seeded by the app itself (SEED_ON_EMPTY).
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && exec node dist/main.js"]
