# syntax=docker/dockerfile:1
FROM node:26.13.1-trixie-slim

ENV NODE_ENV=production
WORKDIR /srv

# Install workspace dependencies from the root lockfile. Workspace manifests are copied first for layer caching.
COPY package.json package-lock.json ./
COPY apps/worker/package.json apps/worker/
COPY apps/web/package.json apps/web/
COPY packages/ai-client/package.json packages/ai-client/
COPY packages/config/package.json packages/config/
COPY packages/database/package.json packages/database/
COPY packages/google/package.json packages/google/
COPY packages/queue/package.json packages/queue/
COPY packages/security/package.json packages/security/
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/validation/package.json packages/validation/
# tsx (root devDependency) runs the TypeScript sources, so dev deps are included.
RUN npm ci --workspace @acadely/worker --include-workspace-root --include=dev

COPY packages ./packages
COPY apps/worker ./apps/worker

USER node
WORKDIR /srv/apps/worker
CMD ["node", "--import", "tsx", "src/index.ts"]
