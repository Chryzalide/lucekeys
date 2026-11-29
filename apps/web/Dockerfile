# Stage 1 : Build statique PWA (@lucekeys/web)
FROM node:22-alpine AS builder

WORKDIR /workspace
RUN corepack enable

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml tsconfig.base.json ./
COPY packages/shared-protocol ./packages/shared-protocol
COPY packages/music-core ./packages/music-core
COPY apps/web ./apps/web

RUN pnpm install --frozen-lockfile && \
    pnpm --filter @lucekeys/web build

# Stage 2 : Image Nginx ultra-légère (~45 Mo) pour le VPS
FROM nginx:1.27-alpine AS runner

COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=builder /workspace/apps/web/dist /usr/share/nginx/html

EXPOSE 80

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1/healthz >/dev/null 2>&1 || exit 1
