import type { IncomingMessage } from 'node:http';
import { Writable } from 'node:stream';

import { describe, expect, it } from 'vitest';

import { createLogger, describeFailure, generateRequestId } from './index';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function requestWith(headers: IncomingMessage['headers']): Pick<IncomingMessage, 'headers'> {
  return { headers };
}

describe('generateRequestId', () => {
  it('honours a safe inbound x-request-id', () => {
    expect(generateRequestId(requestWith({ 'x-request-id': 'edge-123.abc' }))).toBe('edge-123.abc');
  });

  it.each([['has spaces'], ['<script>'], ['x'.repeat(129)], ['']])(
    'replaces the unsafe inbound id %j with a UUID',
    (inbound) => {
      expect(generateRequestId(requestWith({ 'x-request-id': inbound }))).toMatch(UUID);
    },
  );

  it('generates a UUID when no id is supplied', () => {
    expect(generateRequestId(requestWith({}))).toMatch(UUID);
  });
});

describe('describeFailure', () => {
  it('keeps only the innermost code, never the wrapping message with query parameters', () => {
    const wrapped = new Error('Failed query: insert, params: customer text', {
      cause: Object.assign(new Error('could not write'), { code: 'XX000' }),
    });
    expect(describeFailure(wrapped)).toEqual({ errorCode: 'XX000' });
  });

  it('falls back to the innermost message, or to a fixed text for a non-error', () => {
    expect(describeFailure(new Error('outer', { cause: new Error('inner') }))).toEqual({
      errorMessage: 'inner',
    });
    expect(describeFailure('boom')).toEqual({ errorMessage: 'unknown error' });
  });
});

describe('createLogger', () => {
  it('redacts authorization headers and cookies', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = createLogger({ log: { level: 'info' } }, sink);

    logger.info(
      { req: { headers: { authorization: 'Bearer secret-token', cookie: 'session=abc' } } },
      'probe',
    );

    const output = lines.join('');
    expect(output).not.toContain('secret-token');
    expect(output).not.toContain('session=abc');
    expect(output).toContain('[REDACTED]');
  });
});
