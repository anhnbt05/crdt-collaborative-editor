# The application is built and tested once in CI, then copied into this runtime image.
FROM node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c

ARG APP_COMMIT
LABEL org.opencontainers.image.title="SyncWrite" \
      org.opencontainers.image.source="https://github.com/anhnbt05/crdt-collaborative-editor" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.revision="${APP_COMMIT}"

RUN apt-get update \
    && apt-get upgrade --yes --no-install-recommends \
    && rm -rf /var/lib/apt/lists/* /usr/local/lib/node_modules /opt/yarn-* \
        /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /usr/local/bin/yarn /usr/local/bin/yarnpkg \
    && groupadd --gid 10001 syncwrite \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin syncwrite \
    && install -d -m 0700 -o syncwrite -g syncwrite /var/lib/syncwrite
WORKDIR /app
COPY client/dist ./client/dist
COPY server/dist ./server/dist
COPY LICENSE ./LICENSE

ENV NODE_ENV=production \
    NODE_OPTIONS=--max-old-space-size=384 \
    CRDT_ADDRESS=0.0.0.0 \
    CRDT_PORT=1234 \
    CRDT_DATA_DIR=/var/lib/syncwrite
USER 10001:10001
EXPOSE 1234
HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
    CMD node -e "fetch('http://127.0.0.1:1234/healthz',{signal:AbortSignal.timeout(3000)}).then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/dist/server.mjs"]
