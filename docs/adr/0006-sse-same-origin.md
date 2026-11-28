# ADR 0006 — SSE and same-origin routing

- Status: Accepted for development; production proxy proposed ([Spike D](../spikes/d-sse-same-origin.md)).

## Context

The UI streams run events over SSE from Fastify. The web app is served at `/` and the API at `/api` on the same origin, so session cookies work with `EventSource`.

## Decision

- **Development:** the Next.js rewrite `/api/:path*` → `CASELENS_API_ORIGIN/api/:path*` is sufficient. Under both `next dev` and `next start`, it was verified to deliver events incrementally, forward `Last-Event-ID` and cookies, pass keep-alive comments and propagate client aborts.
- **SSE responses must send** `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no` and `Connection: keep-alive`. They must emit keep-alive comments (≤ 15s), set `id:` on every event and resume from `Last-Event-ID`. Without `no-transform`, `next start` gzipped and fully buffered the stream (first byte only at stream end).
- **Production:** a reverse proxy routes `/api/*` directly to Fastify and `/` to Next.js. It must disable buffering and compression for `text/event-stream`, use HTTP/1.1 keep-alive upstream, set read and idle timeouts above the keep-alive interval, forward `Cookie` and `Last-Event-ID`, and set `X-Forwarded-*` (configure Fastify `trustProxy`). This is **not yet verified**; choosing and testing the proxy is part of the deployment phase.

## Consequences

- No WebSockets and no extra dev proxy.
- The Next.js rewrite is a development and fallback path, not the production API route.
