FROM node:24-bookworm-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./

FROM base AS build
RUN npm ci --no-audit --no-fund
COPY app ./app
COPY lib ./lib
COPY public ./public
COPY schemas ./schemas
COPY next.config.ts tsconfig.json ./
RUN npm run build

FROM base AS runtime
ENV NODE_ENV=production
RUN npm ci --omit=dev --no-audit --no-fund

FROM runtime AS web
COPY --from=build --chown=node:node /app/.next ./.next
COPY --chown=node:node public ./public
COPY --chown=node:node next.config.ts ./
USER node
EXPOSE 3000
CMD ["node", "node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0"]

FROM runtime AS worker
COPY tsconfig.json ./
COPY lib ./lib
COPY schemas ./schemas
COPY scripts ./scripts
USER node
CMD ["node", "--import", "tsx", "scripts/worker.ts"]
