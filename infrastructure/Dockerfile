# Two images from one file:
#   docker build -f infrastructure/Dockerfile --target api .        the API, and its command line tools
#   docker build -f infrastructure/Dockerfile --target console .    the staff console and the public site
# No setting or secret goes into an image. They are given when it starts.
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22-bookworm-slim

FROM ${NODE_IMAGE} AS source
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY admin-web/package.json admin-web/
COPY mobile/package.json mobile/

FROM source AS build
ENV NEXT_TELEMETRY_DISABLED=1 STANDALONE=1 MONGOMS_DISABLE_POSTINSTALL=1
# npm ci also downloads the font.
COPY scripts/fonts.mjs scripts/
RUN npm ci --no-audit --no-fund -w @kiosk/shared -w @kiosk/backend -w @kiosk/admin-web --include-workspace-root
COPY . .
RUN npm run build -w @kiosk/backend && npm run build -w @kiosk/admin-web

FROM source AS api-packages
RUN npm ci --no-audit --no-fund --omit=dev --ignore-scripts -w @kiosk/backend

FROM ${NODE_IMAGE} AS api
ARG RELEASE=
ENV NODE_ENV=production RELEASE=${RELEASE}
WORKDIR /app/backend
COPY --from=api-packages /app/node_modules /app/node_modules
COPY --from=build /app/backend/dist ./dist
COPY backend/package.json ./
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]

FROM ${NODE_IMAGE} AS console
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/admin-web/.next/standalone ./
COPY --from=build --chown=node:node /app/admin-web/.next/static ./admin-web/.next/static
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/about').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "admin-web/server.js"]
