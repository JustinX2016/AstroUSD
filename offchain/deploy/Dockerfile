# Multi-stage zero-CGO static build for all 3 aUSD off-chain Go services.
# Usage:
#   docker build --target keeper   -f deploy/Dockerfile -t ausd-keeper .
#   docker build --target indexer  -f deploy/Dockerfile -t ausd-indexer .
#   docker build --target solvency -f deploy/Dockerfile -t ausd-solvency .

FROM golang:1.26-alpine AS builder
WORKDIR /src
COPY go.mod ./
COPY pkg ./pkg
COPY cmd ./cmd
RUN CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/ausd-keeper   ./cmd/ausd-keeper && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/ausd-indexer  ./cmd/ausd-indexer && \
    CGO_ENABLED=0 GOOS=linux go build -trimpath -ldflags="-s -w" -o /out/ausd-solvency ./cmd/ausd-solvency

FROM golang:1.26-alpine AS gnokey-builder
ARG GNO_VERSION=v1.8.1
RUN apk add --no-cache git ca-certificates && \
    CGO_ENABLED=0 GOOS=linux go install -trimpath -ldflags="-s -w" github.com/gnolang/gno/gno.land/cmd/gnokey@${GNO_VERSION}

FROM alpine:3.21 AS keeper
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 ausd && mkdir -p /gnohome && chown ausd:ausd /gnohome
COPY --from=builder /out/ausd-keeper /usr/local/bin/ausd-keeper
COPY --from=gnokey-builder /go/bin/gnokey /usr/local/bin/gnokey
USER ausd
ENV GNOHOME=/gnohome
ENV AUSD_GNOKEY_BIN=/usr/local/bin/gnokey
VOLUME ["/gnohome"]
EXPOSE 8091
ENTRYPOINT ["/usr/local/bin/ausd-keeper"]

FROM alpine:3.21 AS indexer
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 ausd && mkdir -p /data/indexer && chown -R ausd:ausd /data
COPY --from=builder /out/ausd-indexer /usr/local/bin/ausd-indexer
USER ausd
VOLUME ["/data"]
EXPOSE 8092
ENTRYPOINT ["/usr/local/bin/ausd-indexer"]

FROM alpine:3.21 AS solvency
RUN apk add --no-cache ca-certificates && adduser -D -u 10001 ausd
COPY --from=builder /out/ausd-solvency /usr/local/bin/ausd-solvency
USER ausd
EXPOSE 8093
ENTRYPOINT ["/usr/local/bin/ausd-solvency"]
