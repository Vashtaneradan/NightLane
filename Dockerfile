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

# nginx serves the client and sends /api to the worker, which runs in workerd through "wrangler dev".
FROM base
RUN apt-get update && apt-get install -y --no-install-recommends nginx-light tini && rm -rf /var/lib/apt/lists/*
COPY --from=test /ok-test /
COPY --from=build --chown=node:node /app /app
COPY docker/nginx.conf /etc/nginx/nginx.conf
COPY docker/start.sh /start.sh
RUN mkdir /data && chown node:node /data
USER node
WORKDIR /app/apps/server
VOLUME /data
EXPOSE 8080
# The worker answers an unknown API path with 404, so this checks nginx and the worker.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/api/health').then(r=>process.exit(r.status===404?0:1),()=>process.exit(1))"]
ENTRYPOINT ["tini", "--"]
CMD ["/start.sh"]
