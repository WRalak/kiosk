# Two images from one file:
#   docker build -f infrastructure/Dockerfile --target api .        the API, and its command line tools
#   docker build -f infrastructure/Dockerfile --target console .    the staff console and the public site
# No setting or secret goes into an image. They are given when it starts.
ARG NODE_IMAGE=public.ecr.aws/docker/library/node:22-bookworm-slim

FROM ${NODE_IMAGE} AS source
WORKDIR /app
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared-types/package.json packages/shared-types/
COPY packages/design-tokens/package.json packages/design-tokens/
COPY packages/validation/package.json packages/validation/
COPY packages/utilities/package.json packages/utilities/
COPY packages/api-client/package.json packages/api-client/
COPY packages/ui/package.json packages/ui/
COPY packages/authentication/package.json packages/authentication/
COPY apps/backend/package.json apps/backend/
COPY apps/admin/package.json apps/admin/
COPY apps/customer/package.json apps/customer/
COPY apps/business/package.json apps/business/
COPY apps/rider/package.json apps/rider/

FROM source AS build
ENV NEXT_TELEMETRY_DISABLED=1 STANDALONE=1
RUN npm ci --no-audit --no-fund -w @kiosk/shared-types -w @kiosk/design-tokens -w @kiosk/validation -w @kiosk/utilities \
  -w @kiosk/backend -w @kiosk/admin --include-workspace-root
COPY . .
RUN npm run build -w @kiosk/backend && npm run build -w @kiosk/admin

FROM source AS api-packages
RUN npm ci --no-audit --no-fund --omit=dev --ignore-scripts -w @kiosk/backend

FROM ${NODE_IMAGE} AS api
ARG RELEASE=
ENV NODE_ENV=production RELEASE=${RELEASE}
WORKDIR /app/apps/backend
COPY --from=api-packages /app/node_modules /app/node_modules
COPY --from=build /app/apps/backend/dist ./dist
COPY apps/backend/package.json ./
COPY apps/backend/migrations ./migrations
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||8787)+'/health/ready').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--enable-source-maps", "dist/server.js"]

FROM ${NODE_IMAGE} AS console
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build --chown=node:node /app/apps/admin/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/admin/.next/static ./apps/admin/.next/static
COPY --from=build --chown=node:node /app/apps/admin/public ./apps/admin/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=4 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:3000/about').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/admin/server.js"]
