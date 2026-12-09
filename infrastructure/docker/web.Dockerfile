# syntax=docker/dockerfile:1
FROM node:26.13.1-trixie-slim AS build
WORKDIR /srv

COPY package.json package-lock.json ./
COPY apps/web/package.json apps/web/
COPY apps/worker/package.json apps/worker/
COPY packages/ai-client/package.json packages/ai-client/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/google/package.json packages/google/
COPY packages/queue/package.json packages/queue/
COPY packages/security/package.json packages/security/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/validation/package.json packages/validation/
RUN npm ci --workspace @acadely/web --include-workspace-root

COPY packages ./packages
COPY apps/web ./apps/web
# The package scripts run through this wrapper (it loads a root .env when one exists).
COPY infrastructure/scripts ./infrastructure/scripts
ENV NEXT_OUTPUT=standalone
# The public URL decides the HTTPS-only headers (HSTS, upgrade-insecure-requests), which
# Next.js computes at build time. Pass it as a build argument (docker-compose.prod.yml).
ARG APP_URL=http://localhost:3000
ENV APP_URL=$APP_URL
RUN npm run build -w @acadely/web

FROM node:26.13.1-trixie-slim AS runtime
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /srv
COPY --from=build --chown=node:node /srv/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /srv/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /srv/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
