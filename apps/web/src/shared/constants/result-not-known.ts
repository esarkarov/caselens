/** A command whose answer proves neither that it was carried out nor that it was not. */
export const RESULT_NOT_KNOWN =
  'The server is unavailable right now, so the result is not known. Check the case before you try again.';

/** A `500`: the server answered, and may have saved part of the command before it failed. */
export const SERVER_ERROR_NOT_KNOWN =
  'The server had an error, so the result is not known. Check the case before you try again.';

/** An error of the page itself after a command went out: the server is not to blame for it. */
export const UNEXPECTED_NOT_KNOWN =
  'Something went wrong, so the result is not known. Check the case before you try again.';
