import { randomInt, randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import type { IncomingMessage } from 'node:http';
import path from 'node:path';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { createLogger, describeFailure, describeRequest, generateRequestId } from './index';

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

const SENTENCE = `My card ending ${String(randomInt(1000, 9999))} was charged twice, please call me`;

class QueryFailure extends Error {
  constructor(
    readonly query: string,
    readonly params: unknown[],
    cause: unknown,
  ) {
    super(`Failed query: ${query}\nparams: ${params.join(',')}`, { cause });
  }
}

const databaseError = () =>
  Object.assign(new Error(`invalid input: "${SENTENCE}"`), {
    code: '23514',
    detail: `Failing row contains (${SENTENCE}).`,
    where: `PL/pgSQL function with ${SENTENCE}`,
    hint: SENTENCE,
    constraint: 'messages_interaction_size_ck',
    table: 'messages',
  });

describe('describeFailure', () => {
  it('keeps the names, the database code, constraint and table, and nothing that holds values', () => {
    const wrapped = new QueryFailure('insert into "messages"', [SENTENCE], databaseError());

    const fields = describeFailure(wrapped);

    expect(fields).toMatchObject({
      errorName: 'QueryFailure',
      causeName: 'Error',
      errorCode: '23514',
      constraint: 'messages_interaction_size_ck',
      table: 'messages',
    });
    expect(JSON.stringify(fields)).not.toContain(SENTENCE);
    expect(JSON.stringify(fields)).not.toContain('Failed query');
  });

  it('keeps the stack frames and cuts the header, even a message shaped like a frame', () => {
    const error = new Error(`${SENTENCE}\n    at planted (customer-text.js:1:1)`);

    const { stack } = describeFailure(error);

    expect(stack).toContain('logging.test.ts');
    expect(stack).not.toContain(SENTENCE);
    expect(stack).not.toContain('planted');
    expect(stack?.split('\n').every((line) => line.startsWith('at '))).toBe(true);
  });

  it('drops a stack whose header no longer matches the message', () => {
    const error = new Error(SENTENCE);
    expect(error.stack).toContain(SENTENCE);
    error.message = 'changed';

    expect(describeFailure(error).stack).toBeUndefined();
  });

  it('keeps the issue codes of a schema failure, never the value', () => {
    const result = z.object({ amount: z.number() }).safeParse({ amount: SENTENCE });
    if (result.success) throw new Error('expected a failure');

    const fields = describeFailure(result.error);

    expect(fields).toMatchObject({ errorName: 'ZodError', issueCodes: ['invalid_type'] });
    expect(JSON.stringify(fields)).not.toContain(SENTENCE);
  });

  it('names an application error by its code and stops on a cause cycle', () => {
    const first = new Error(SENTENCE);
    const second = Object.assign(new Error(SENTENCE, { cause: first }), { code: 'ECONNRESET' });
    first.cause = second;

    expect(describeFailure(second)).toMatchObject({ errorName: 'Error', errorCode: 'ECONNRESET' });
    expect(describeFailure('boom')).toEqual({ errorName: 'NonError' });
    expect(describeFailure({ message: SENTENCE })).toEqual({ errorName: 'NonError' });
  });

  it('keeps the status, type and request id of a model provider failure, never its text', () => {
    const requestId = `req_${randomUUID().replaceAll('-', '')}`;
    const provider = Object.assign(new Error('The model provider returned an error'), {
      name: 'ProviderFailure',
      providerStatus: 400,
      providerErrorType: 'invalid_request_error',
      providerRequestId: requestId,
      providerReason: 'tool_choice',
      responseBody: SENTENCE,
    });
    const failure = new Error(SENTENCE, { cause: provider });

    const fields = describeFailure(failure);

    expect(fields).toMatchObject({
      causeName: 'ProviderFailure',
      providerStatus: 400,
      providerErrorType: 'invalid_request_error',
      providerRequestId: requestId,
      providerReason: 'tool_choice',
    });
    expect(JSON.stringify(fields)).not.toContain(SENTENCE);
  });

  it('drops provider fields that are not a status code or an identifier', () => {
    const provider = Object.assign(new Error('x'), {
      name: 'ProviderFailure',
      providerStatus: 4000,
      providerErrorType: SENTENCE,
      providerRequestId: SENTENCE,
      providerReason: SENTENCE,
    });

    const fields = describeFailure(provider);

    expect(fields).not.toHaveProperty('providerStatus');
    expect(fields).not.toHaveProperty('providerReason');
    expect(JSON.stringify(fields)).not.toContain(SENTENCE);
  });

  it('ignores a code or identifier that is not a plain identifier', () => {
    const error = Object.assign(new Error('x'), { code: SENTENCE, table: SENTENCE });

    expect(JSON.stringify(describeFailure(error))).not.toContain(SENTENCE);
  });
});

describe('error logging in the API source', () => {
  const SOURCE = fileURLToPath(new URL('../..', import.meta.url));
  const RAW_ERROR =
    /\.(?:trace|debug|info|warn|error|fatal)\(\s*(?:\{[^{}]*\b(?:err|error|cause)\b\s*[:,}]|(?:err|error|cause|reason)\s*[,)])/;

  const sourceFiles = (directory: string): string[] =>
    readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
      const full = path.join(directory, entry.name);
      if (entry.isDirectory()) return sourceFiles(full);
      return entry.name.endsWith('.ts') && !entry.name.endsWith('.test.ts') ? [full] : [];
    });

  it('passes every logged failure through describeFailure', () => {
    const offenders = sourceFiles(SOURCE).filter((file) =>
      RAW_ERROR.test(readFileSync(file, 'utf8')),
    );

    expect(offenders.map((file) => path.relative(SOURCE, file))).toEqual([]);
  });

  it('recognizes the raw forms it forbids', () => {
    for (const line of [
      "request.log.error({ err: error }, 'request failed');",
      "logger.warn({ err }, 'x');",
      "log.error({ sessionId, error }, 'x');",
      "logger.fatal(reason, 'x');",
    ]) {
      expect(RAW_ERROR.test(line), line).toBe(true);
    }
    expect(RAW_ERROR.test("log.error({ ...describeFailure(err), sessionId }, 'x');")).toBe(false);
  });
});

describe('describeRequest', () => {
  it('logs the path of a request without its query string', () => {
    expect(
      describeRequest({
        method: 'GET',
        url: `/api/v1/audit?type=${encodeURIComponent(SENTENCE)}&to=2026-12-01`,
        host: 'api.test',
        ip: '127.0.0.1',
      }),
    ).toEqual({
      method: 'GET',
      url: '/api/v1/audit',
      host: 'api.test',
      remoteAddress: '127.0.0.1',
    });
    expect(describeRequest({ method: 'GET', url: '/readyz' }).url).toBe('/readyz');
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

  it('redacts the CSRF token header, and its cookie with the other cookies', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = createLogger({ log: { level: 'info' } }, sink);
    const token = randomUUID();

    logger.info(
      { req: { headers: { 'x-csrf-token': token, cookie: `caselens-csrf=${token}` } } },
      'probe',
    );
    logger.info({ headers: { 'x-csrf-token': token } }, 'probe');
    logger.info(
      { res: { headers: { 'set-cookie': [`caselens-csrf=${token}; Path=/`] } } },
      'probe',
    );

    const output = lines.join('');
    expect(output).not.toContain(token);
    expect(output.match(/\[REDACTED\]/g)).toHaveLength(4);
  });

  it('describes an error object passed under err or error instead of serializing it', () => {
    const lines: string[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, callback) {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = createLogger({ log: { level: 'info' } }, sink);
    const failure = new QueryFailure('insert', [SENTENCE], databaseError());

    logger.error({ err: failure }, 'probe');
    logger.error({ error: failure }, 'probe');

    const output = lines.join('');
    expect(output).not.toContain(SENTENCE);
    expect(output.match(/"errorCode":"23514"/g)).toHaveLength(2);
  });
});
