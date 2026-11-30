FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# NEXT_PUBLIC_ values are fixed at build time; Railway passes service variables as build args.
ARG NEXT_PUBLIC_OFFICE_SHORT_NAME NEXT_PUBLIC_OFFICE_NAME NEXT_PUBLIC_OFFICE_TAGLINE NEXT_PUBLIC_OFFICE_BRAND NEXT_PUBLIC_OFFICE_APP_NAME
ARG NEXT_PUBLIC_OFFICE_PHONE NEXT_PUBLIC_OFFICE_WHATSAPP NEXT_PUBLIC_OFFICE_ADDRESS
RUN npx prisma generate && npx next build
RUN npm prune --omit=dev

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
COPY --from=build --chown=node:node /app ./
USER node
# Migrations and the restricted database role come first, so the app never starts without them.
CMD ["sh", "-c", "node scripts/railway-release.mjs && exec npx next start"]
