FROM node:22-bookworm-slim AS base
ENV CI=true WRANGLER_SEND_METRICS=false NO_UPDATE_NOTIFIER=1
# workerd does not start without CA certificates
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*

FROM base AS source
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile

# Typecheck and build run in parallel. A failure stops the image build.
FROM source AS typecheck
RUN pnpm typecheck && touch /ok-typecheck

FROM source AS build
RUN pnpm build && touch /ok-build

# The tests are sensitive to CPU load, so they wait for the two stages above.
FROM source AS test
COPY --from=typecheck /ok-typecheck /
COPY --from=build /ok-build /
RUN pnpm test && touch /ok-test

# The worker runs in workerd through "wrangler dev". It is only reachable through the web container.
FROM base AS server
COPY --from=test /ok-test /
COPY --from=build --chown=node:node /app /app
RUN mkdir /data && chown node:node /data
USER node
WORKDIR /app/apps/server
CMD ["node_modules/.bin/wrangler", "dev", "--ip", "0.0.0.0", "--port", "8787", "--persist-to", "/data"]

FROM nginx:alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/client/dist /usr/share/nginx/html
