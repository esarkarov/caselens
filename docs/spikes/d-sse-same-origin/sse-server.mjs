// Spike D throwaway upstream (not product code). Plain node:http so it needs no dependencies.
// Usage: node docs/spikes/d-sse-same-origin/sse-server.mjs   (listens on 127.0.0.1:4000)
import { createServer } from 'node:http';

const PORT = 4000;
const EVENTS_PER_CONNECTION = 3;
const observations = [];
const started = Date.now();
const elapsed = () => Date.now() - started;

const server = createServer((req, res) => {
  if (req.url === '/api/v1/spike/observations') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify(observations, null, 2));
    return;
  }
  const url = new URL(req.url ?? '/', 'http://upstream');
  if (url.pathname !== '/api/v1/spike/sse') {
    res.writeHead(404).end();
    return;
  }

  const lastEventId = Number(req.headers['last-event-id'] ?? 0);
  const record = {
    connectedAtMs: elapsed(),
    lastEventId: req.headers['last-event-id'] ?? null,
    cookie: req.headers.cookie ?? null,
    acceptEncoding: req.headers['accept-encoding'] ?? null,
    forwardedFor: req.headers['x-forwarded-for'] ?? null,
    closedBy: null,
  };
  observations.push(record);

  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': url.searchParams.has('allow-transform')
      ? 'no-cache'
      : 'no-cache, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  res.write(': connected\n\nretry: 500\n\n');

  let sent = 0;
  const keepAlive = setInterval(() => res.write(`: keep-alive ${String(elapsed())}\n\n`), 300);
  const tick = setInterval(() => {
    sent += 1;
    const id = lastEventId + sent;
    res.write(
      `id: ${String(id)}\nevent: tick\ndata: ${JSON.stringify({ id, serverMs: elapsed() })}\n\n`,
    );
    if (sent === EVENTS_PER_CONNECTION) {
      stop('server');
      res.end();
    }
  }, 1000);

  const stop = (by) => {
    clearInterval(keepAlive);
    clearInterval(tick);
    record.closedBy ??= by;
    record.closedAtMs ??= elapsed();
  };
  req.on('close', () => stop('client'));
});

server.listen(PORT, '127.0.0.1', () => {
  process.stdout.write(`spike SSE upstream on http://127.0.0.1:${String(PORT)}\n`);
});
