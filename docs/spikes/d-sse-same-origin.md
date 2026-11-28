# Spike D — SSE through same-origin routing

Date: 2026-11-29. Status: complete for development; production proxy **not** verified. Sources: [`d-sse-same-origin/sse-server.mjs`](d-sse-same-origin/sse-server.mjs), [`d-sse-same-origin/probe.mjs`](d-sse-same-origin/probe.mjs).

## Question

With the web app at `/` and the API at `/api`, does Server-Sent Events traffic through the Next.js rewrite behave correctly? Specifically:

- events arrive incrementally
- `Last-Event-ID` is forwarded
- keep-alive comments pass through
- the session cookie is sent by `EventSource`
- nothing is buffered or compressed
- client disconnects reach the server

## Method

- Upstream: a dependency-free `node:http` SSE endpoint on `127.0.0.1:4000/api/v1/spike/sse`. It sends `: connected` and `retry: 500`, a keep-alive comment every 300ms and an `id:`/`event: tick` every 1s. It ends after 3 events to force an `EventSource` reconnect, and records each request's `Last-Event-ID`, `Cookie`, `Accept-Encoding` and who closed the connection.
- Proxy: the real `apps/web` rewrite (`/api/:path*` → `CASELENS_API_ORIGIN/api/:path*`).
- Probe 1: `fetch` through `http://127.0.0.1:3000` with `Accept-Encoding: gzip, deflate, br`, `Last-Event-ID: 41` and a cookie. Timestamps each chunk and aborts after two ticks.
- Probe 2: Chromium (Playwright) with an `HttpOnly` cookie, running `new EventSource('/api/v1/spike/sse')` on the web origin and collecting 5 ticks.
- Both probes were run against `next dev` (Turbopack) **and** against `next build` + `next start`.

## Confirmed

Same results under `next dev` and `next start`:

| Check                     | Result                                                                                                                  |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Incremental delivery      | Chunks arrived at ≈30, 330, 640, 950ms (keep-alives) and ≈1030 / 2030ms (ticks). No batching.                           |
| Keep-alive comments       | Every `: keep-alive` comment was delivered individually.                                                                |
| Compression               | With `Cache-Control: no-cache, no-transform`, the response had no `Content-Encoding` even though gzip/br was requested. |
| `Last-Event-ID`           | Forwarded: the upstream saw `41` from fetch. After Chromium's automatic reconnect, it saw `3` and resumed at id 4.      |
| Cookie with `EventSource` | The HttpOnly cookie was sent and forwarded (`caselens.session=browser-probe` upstream).                                 |
| Disconnect / abort        | Aborting the fetch closed the upstream request (`closedBy: client`), so the server can stop work.                       |
| Headers                   | `content-type: text/event-stream`, `x-accel-buffering: no` and `transfer-encoding: chunked` all passed through.         |
| `X-Forwarded-For`         | **Not** added by the Next proxy (null upstream).                                                                        |

**Critical finding (`next start`):** when the upstream omitted `no-transform` (`Cache-Control: no-cache` only), Next's built-in compression gzipped the stream and **buffered it**. The first byte arrived at ≈3077ms, which was only when the upstream ended. Pages are gzipped by `next start` by default (`Content-Encoding: gzip` seen on `/`).

## Assumed / unverified

- Any production reverse proxy or CDN. **No production proxy was tested.**
- Long-lived idle connections beyond a few seconds, HTTP/2 and many concurrent streams.
- Behaviour under `next dev` without `no-transform`: not tested, because dev mode doesn't compress.

## Limitations

- The upstream was `node:http`, not Fastify. Fastify SSE via `reply.raw` uses the same Node stream, but this wasn't exercised.
- The test was on localhost only; the timings show ordering, not production latency.

## Decision

1. **The SSE contract (Phase 3) must send** `Content-Type: text/event-stream`, `Cache-Control: no-cache, no-transform`, `X-Accel-Buffering: no` and `Connection: keep-alive`. It must send a keep-alive comment at a regular interval (≤ 15s; below the proxy idle timeout), set `id:` on every event and honour `Last-Event-ID`. It must stop work when the request closes.
2. **Development:** the Next.js rewrite is sufficient; no extra dev proxy is needed.
3. **Production:** put a real reverse proxy in front of both apps and route `/api/*` straight to Fastify. Don't depend on Next rewrites for the API. Required proxy settings:
   - nginx: `proxy_buffering off` (or honour `X-Accel-Buffering: no`), `proxy_http_version 1.1`, `proxy_set_header Connection ''`, `proxy_read_timeout` above the keep-alive interval (for example 1h), `gzip off` for `text/event-stream`.
   - Any proxy or CDN: no response buffering and no compression for `text/event-stream`; idle timeouts longer than the keep-alive interval; forward `Cookie` and `Last-Event-ID`; set `X-Forwarded-For`/`-Proto` and configure Fastify `trustProxy` accordingly.

## Impact on the PRD

The PRD should state the SSE header contract above and note that production routing of `/api` is done by the reverse proxy, not by Next.js.
