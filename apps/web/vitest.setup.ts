import '@testing-library/jest-dom/vitest';

import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';

// Node's Request rejects relative URLs; resolve them against location as a browser does.
const NodeRequest = globalThis.Request;

class DocumentRelativeRequest extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(typeof input === 'string' ? new URL(input, globalThis.location.href) : input, init);
  }
}

globalThis.Request = DocumentRelativeRequest;

afterEach(() => {
  cleanup();
});
