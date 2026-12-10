# Builds and runs SetStack with Go route handlers.
# Build on the machine (or CPU architecture) that will run it: Next compiles
# Go routes for the build host only, so an arm64 Oracle VM needs an arm64 build.
FROM golang:1.24-bookworm AS go

FROM node:22-bookworm-slim AS build
COPY --from=go /usr/local/go /usr/local/go
ENV PATH=/usr/local/go/bin:$PATH NEXT_TELEMETRY_DISABLED=1
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY go.mod go.sum ./
RUN go mod download
COPY . .
RUN npx next build

FROM node:22-bookworm-slim AS run
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public* ./public/
COPY --from=build /app/next.config.ts ./
EXPOSE 3000
USER node
CMD ["npx", "next", "start", "-p", "3000"]
