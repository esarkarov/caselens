import { ServerEvent } from '@caselens/contracts';

import { waitFor } from './agent-support';

export interface Frame {
  readonly id?: string;
  readonly event?: string;
  readonly data?: string;
  readonly retry?: string;
  readonly comment?: string;
}

export interface StreamResponse {
  readonly status: number;
  readonly headers: Headers;
  readonly frames: Frame[];
  /** Raw body of a response that is not a stream. */
  readonly body: string;
  readonly isOpen: () => boolean;
  seqs(): number[];
  events(): { seq: number; event: ServerEvent }[];
  comments(): number;
  untilSeq(seq: number): Promise<void>;
  untilEnd(timeoutMs?: number): Promise<void>;
  close(): void;
}

function parseBlock(block: string): Frame {
  const frame: Record<string, string> = {};
  for (const line of block.split('\n')) {
    if (line.startsWith(':')) frame.comment = line.slice(1).trim();
    else {
      const at = line.indexOf(': ');
      frame[line.slice(0, at)] = line.slice(at + 2);
    }
  }
  return frame;
}

function parseFrames(text: string): Frame[] {
  return text.split('\n\n').slice(0, -1).map(parseBlock);
}

export async function openStream(
  url: string,
  headers: Record<string, string | undefined> = {},
): Promise<StreamResponse> {
  const controller = new AbortController();
  const response = await fetch(url, {
    signal: controller.signal,
    headers: Object.fromEntries(
      Object.entries(headers).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
  });
  const frames: Frame[] = [];
  let open = true;
  let body = '';

  if (response.headers.get('content-type') === 'text/event-stream' && response.body) {
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    void (async () => {
      let pending = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          pending += value;
          const end = pending.lastIndexOf('\n\n');
          if (end === -1) continue;
          frames.push(...parseFrames(pending.slice(0, end + 2)));
          pending = pending.slice(end + 2);
        }
      } catch (error) {
        if (!controller.signal.aborted) throw error;
      } finally {
        open = false;
      }
    })();
  } else {
    body = await response.text();
    open = false;
  }

  const seqs = () => frames.flatMap((frame) => (frame.id ? [Number(frame.id)] : []));

  return {
    status: response.status,
    headers: response.headers,
    frames,
    body,
    isOpen: () => open,
    seqs,
    events: () =>
      frames.flatMap((frame) =>
        frame.id && frame.data
          ? [{ seq: Number(frame.id), event: ServerEvent.parse(JSON.parse(frame.data)) }]
          : [],
      ),
    comments: () => frames.filter((frame) => frame.comment !== undefined).length,
    untilSeq: (seq) => waitFor(() => seqs().includes(seq), 5_000, 5),
    untilEnd: (timeoutMs = 5_000) => waitFor(() => !open, timeoutMs, 5),
    close() {
      controller.abort();
    },
  };
}
