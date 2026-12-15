# Base Node.js 22 LTS image
FROM node:22-alpine AS base

# Stage 1: Install full dependencies from lockfile
FROM base AS deps
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

# Stage 2: Prune devDependencies offline so Prisma CLI and its runtime dependencies
# are available in the runner stage with zero network calls
FROM deps AS prod-deps
RUN npm prune --omit=dev

# Stage 3: Generate Prisma Client and build standalone Next.js output
FROM base AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .

RUN npx prisma generate
RUN npm run build

# Stage 4: Hardened production runtime (fully offline, non-root)
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

RUN addgroup --system --gid 1001 nodejs \
  && adduser --system --uid 1001 nextjs

# Copy offline-pruned production node_modules (includes Prisma CLI + engines + deps)
COPY --from=prod-deps /app/node_modules ./node_modules

# Copy Next.js standalone build and static assets
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static

# Copy Prisma schema, migrations, and generated client
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client

# Copy startup entrypoint
COPY --chown=nextjs:nodejs docker-start.sh ./docker-start.sh
RUN chmod 755 ./docker-start.sh

# Create persistent SQLite data and uploads directories with strict permissions
RUN mkdir -p /app/data /app/uploads \
  && chown -R nextjs:nodejs /app \
  && chmod 700 /app/data /app/uploads

USER nextjs

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1

CMD ["./docker-start.sh"]
