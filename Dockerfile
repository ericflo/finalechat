# syntax=docker/dockerfile:1@sha256:87999aa3d42bdc6bea60565083ee17e86d1f3339802f543c0d03998580f9cb89

# ---- Web app ---------------------------------------------------------------
# An ordinary Docker build uses the Node image's npm. Woodpecker supplies
# its patched copy as a named context before any project packages are read.
ARG NPM_SOURCE=node-base
FROM node:22.24.0-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS node-base
FROM ${NPM_SOURCE} AS npm-source
FROM node-base AS web
RUN rm -rf /usr/local/lib/node_modules/npm
COPY --from=npm-source /usr/local/lib/node_modules/npm/ /usr/local/lib/node_modules/npm/
RUN npm --version
RUN apt-get update && apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
WORKDIR /src/web
COPY web/package.json web/package-lock.json ./
RUN --mount=type=cache,id=finalechat-npm,target=/root/.npm,sharing=locked \
    npm ci --no-audit --no-fund
COPY web/ ./
ARG VERSION=dev
ENV FINALECHAT_VERSION=$VERSION
# Type checks for the app and the service worker gate the bundle.
RUN npm run build

# ---- Integration suite -----------------------------------------------------
# The Go suite exercises real SQL, LISTEN/NOTIFY fan-out and long-polls, so it
# runs against the same PostgreSQL major as production. The Go toolchain is
# copied from the official image into the postgres image; both are Alpine.
FROM golang:1.26.12-alpine@sha256:e48d0fb2a2d1aa6959b08cc4424ac6ec0f166af3812b6beec13b56dfc401c674 AS toolchain
RUN apk upgrade --no-cache
# Build PostgreSQL's exact gosu release against the patched Go runtime.
ADD --checksum=sha256:2b70da8a5480fafedc16bb1fc91b572f064d03df736cbd91a616af2f1b66ab51 \
    https://codeload.github.com/tianon/gosu/tar.gz/29b939aa5bd4dc588af765b8248f6e39150d2565 /tmp/gosu.tar.gz
RUN mkdir /tmp/gosu && tar -xzf /tmp/gosu.tar.gz -C /tmp/gosu --strip-components=1 \
    && cd /tmp/gosu && CGO_ENABLED=0 go build -mod=readonly -trimpath -ldflags="-s -w -X main.Version=1.20" -o /usr/local/bin/gosu .
FROM postgres:16-alpine@sha256:a0aa83bb6b608d6d3471e79745b6be0fd25f09d1ae6a2ad87bb4b0074816ffbf AS test
RUN apk upgrade --no-cache
COPY --from=toolchain /usr/local/bin/gosu /usr/local/bin/gosu
COPY --from=toolchain /usr/local/go /usr/local/go
ENV PATH=/usr/local/go/bin:$PATH GOPATH=/go GOFLAGS=-mod=readonly CGO_ENABLED=0
WORKDIR /src
COPY go.mod go.sum ./
RUN --mount=type=cache,id=finalechat-go-mod,target=/go/pkg/mod,sharing=locked \
    go mod download
COPY . ./
COPY --from=web /src/internal/webassets/dist ./internal/webassets/dist
RUN --mount=type=cache,id=finalechat-go-mod,target=/go/pkg/mod,sharing=locked \
    --mount=type=cache,id=finalechat-go-build,target=/root/.cache/go-build,sharing=locked \
    set -eu \
    && mkdir -p /tmp/pg && chown postgres:postgres /tmp/pg \
    && gosu postgres initdb -D /tmp/pg --auth=trust >/dev/null \
    # Unix socket only: concurrent builds on one runner can share a network
    # namespace, and a fixed TCP port then fails to bind. The socket lives in
    # this build's own /tmp. Print the server log if it still will not start.
    && { gosu postgres pg_ctl -D /tmp/pg -o "-k /tmp -c listen_addresses=''" -l /tmp/pg.log -w start >/dev/null || { cat /tmp/pg.log; exit 1; }; } \
    && gosu postgres createdb -h /tmp finalechat_test \
    && test -z "$(gofmt -l cmd internal assets.go)" \
    && go vet ./... \
    && FINALECHAT_TEST_DATABASE_URL='postgres://postgres@/finalechat_test?host=/tmp&sslmode=disable' go test -count=1 ./... \
    && gosu postgres pg_ctl -D /tmp/pg -w stop >/dev/null \
    && date -u +%Y-%m-%dT%H:%M:%SZ >/tmp/tests-passed

# ---- Server ----------------------------------------------------------------
FROM golang:1.26.12-bookworm@sha256:3b99e9aac875be108f84977411858dff8155b1ee26f154a4c025139f7b3353ff AS build
RUN apt-get -o APT::Update::Error-Mode=any update && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y && rm -rf /var/lib/apt/lists/*
WORKDIR /src
ENV CGO_ENABLED=0 GOOS=linux GOARCH=amd64 GOFLAGS=-mod=readonly
COPY go.mod go.sum ./
RUN --mount=type=cache,id=finalechat-go-mod,target=/go/pkg/mod,sharing=locked \
    go mod download
COPY . ./
COPY --from=web /src/internal/webassets/dist ./internal/webassets/dist
# The binary is only built once the suite has passed in the same graph, so a
# published image can never skip its tests.
COPY --from=test /tmp/tests-passed /tmp/tests-passed
ARG VERSION=dev
RUN --mount=type=cache,id=finalechat-go-mod,target=/go/pkg/mod,sharing=locked \
    --mount=type=cache,id=finalechat-go-build-bookworm,target=/root/.cache/go-build,sharing=locked \
    go build -trimpath -ldflags "-s -w -X main.version=$VERSION" -o /out/finalechat ./cmd/finalechat

# ---- Runtime ---------------------------------------------------------------
FROM gcr.io/distroless/static-debian12:nonroot@sha256:afa5c872c891853ca7fcf1f12c3edb23f7eeef36189728842dd51042ff57f7ab
COPY --from=build /out/finalechat /finalechat
ENV FINALECHAT_ADDR=:8080 TZ=UTC
USER 65532:65532
EXPOSE 8080
ENTRYPOINT ["/finalechat"]
CMD ["serve"]
