# Build context is the repo root, because the only lockfile lives there.
#   docker build -f be/Dockerfile .

FROM node:22-alpine AS base
WORKDIR /app
# npm ci checks every workspace in the lockfile, so both manifests are needed.
COPY package.json package-lock.json ./
COPY be/package.json be/
COPY fe/package.json fe/

# Development: all dependencies, source bind-mounted by compose, restarts on change.
FROM base AS dev
RUN npm ci -w be --include-workspace-root=false
COPY be/ be/
WORKDIR /app/be
EXPOSE 8000
CMD ["node", "--watch", "src/server.js"]

# Production: runtime dependencies only, run as the unprivileged node user.
FROM base AS prod
ENV NODE_ENV=production
RUN npm ci -w be --include-workspace-root=false --omit=dev && npm cache clean --force
COPY be/ be/
WORKDIR /app/be
USER node
EXPOSE 8000
CMD ["node", "src/server.js"]
