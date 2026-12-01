const NodeRequest = globalThis.Request;

class DocumentRelativeRequest extends NodeRequest {
  constructor(input: RequestInfo | URL, init?: RequestInit) {
    super(typeof input === 'string' ? new URL(input, globalThis.location.href) : input, init);
  }
}

globalThis.Request = DocumentRelativeRequest;
