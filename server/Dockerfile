FROM oven/bun:1.5.0-alpine AS bun

FROM node:26.15.1-alpine AS packages
WORKDIR /app
COPY --from=bun /usr/local/bin/bun /usr/local/bin/
COPY package.json bun.lock ./
# Without the peers of @prisma/client: the command line of Prisma, and TypeScript
RUN bun install --frozen-lockfile --production --omit peer

FROM packages AS build
RUN bun install --frozen-lockfile
COPY . .
RUN bun run generate && bun run build

# Creates the tables, and stops
FROM build AS migrate
USER node
CMD ["bun", "run", "migrate"]

# Contains all five services. The command in docker-compose.yml says which one to start.
FROM node:26.15.1-alpine
WORKDIR /app
ENV NODE_ENV=production NODE_OPTIONS=--enable-source-maps HOST=0.0.0.0
COPY --from=packages /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY proto proto
USER node
