FROM node:22-alpine AS build
WORKDIR /app
# Public origin used for canonical URLs, sitemap entries and llms.txt.
# Pass it at build time: docker build --build-arg SITE_URL=https://example.org .
ARG SITE_URL
ENV SITE_URL=$SITE_URL
RUN npm install -g pnpm@10.30.2
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json ./apps/web/package.json
COPY apps/api/package.json ./apps/api/package.json
COPY packages/data/package.json ./packages/data/package.json
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm --filter @atlas/api build --no-snapshot

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production PORT=8000
COPY --from=build /app/apps/api/dist ./apps/api/dist
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8000/api/health || exit 1
CMD ["node", "apps/api/dist/prod-server.js"]
