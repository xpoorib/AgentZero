# AgentZero — production image (Next.js standalone-friendly build).
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# DATABASE_URL/AUTH_SECRET are runtime concerns; provide harmless build-time
# values so prerendering dynamic pages does not require real secrets.
ENV DATABASE_URL="file:./dev.db" AUTH_SECRET="build-time-placeholder-not-used-at-runtime-000" RUNNER_MODE=local NEXT_TELEMETRY_DISABLED=1
RUN npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN addgroup -S agentzero && adduser -S agentzero -G agentzero
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/generated ./generated
COPY --from=builder /app/sample-benchmarks ./sample-benchmarks
COPY --from=builder /app/scripts ./scripts
USER agentzero
EXPOSE 3000
CMD ["npm", "run", "start"]
