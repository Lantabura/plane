# Build context: apps/realtime. No dependencies to install, Bun runs the TypeScript directly.
FROM oven/bun:1.4.5-alpine

WORKDIR /app
COPY src ./src

ENV NODE_ENV=production \
    PORT=3000
USER bun
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["bun", "src/main.ts"]
