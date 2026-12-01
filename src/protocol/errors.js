// Protocol errors carry a stable `code` that the client, UI and tests switch on.
export class ProtocolError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ProtocolError';
    this.code = code;
  }
}
