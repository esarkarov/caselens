# shared/api

Every HTTP request of the web app to `/api/v1`, and every question about a request that failed. Only this folder imports Axios.

## Files

- `index.ts` — what other folders import. It has only exports.
- `http-client.ts` — `httpClient.get`, `post` and `patch`. Every answer is checked against its contract.
- `transport.ts` — sends one request with Axios, and turns a status or a broken connection into an error.
- `csrf-token.ts` — reads the CSRF token from the cookie, and asks for one when there is none.
- `api-error.ts` — `ApiError`, the server refused or failed, and `ApiContractError`, the answer has the wrong shape.
- `error-checks.ts` — `classifyApiError` and the single questions, such as `isUnauthenticated`.
- `api-path.ts` — the base address and the type of a path. Apart, so that the other files do not import each other in a circle.

## The way of a `POST`

1. `httpClient.post(path, body, schema)` asks `getCsrfToken` for the token.
2. `getCsrfToken` reads the cookie. Without one it asks `GET /me` once and reads the cookie again.
3. `sendRequest` sends the request with the header `x-csrf-token`.
4. A status outside 200 to 299 throws `ApiError`. No answer throws a `TypeError`.
5. `checkContract` parses the answer with the schema, or throws `ApiContractError`.

A `GET` has steps 3 to 5, and no token.

## Reading an error

`classifyApiError(error)` gives one kind for every error, with the values that belong to it, so a `switch` can cover them all. New code uses it. The single questions are for code that needs only one answer.

For a command, `unreachable`, `aborted`, `contract_broken`, `server_error` and `unavailable` do not say that nothing happened: the server may have done the work. Show the result as not known, unless the route proves otherwise.

## Traps

The code has no comments, so these are the places where a simpler version would be wrong. A test protects each one unless it says otherwise.

- **A redirect is an error** (`redirect: 'error'`). The API sends none, and the browser would otherwise follow one to another host and give its answer to the page.
- **The cookie is read for every request.** A token that stays in a variable would be the old one after a sign-in in another tab.
- **Without a cookie, several commands at the same time ask `GET /me` once.** They share `tokenRequest`. If the question fails, the command is sent without a token, and the server refuses it.
- **The sign-in asks for no token,** because there is no session to ask for.
- **Only a request that changes something can carry a token.** The type `ReadRequest` in `transport.ts` has no place for one.
- **Nothing is sent again here.** After a refused token the page has to be loaded again.
- **`error-checks.ts` imports nothing and reads an error by its shape.** The root layout uses it on every page, and an import of the error classes would bring Axios or Zod with it. The rules `web-error-checks-alone` and `web-layout-no-axios-or-zod` protect it.
- **Files of the root layout and `utils/` import `error-checks.ts` directly,** not `index.ts`, for the same reason.
- **The words in `NOT_VERIFIED_MESSAGE` and `DENIAL_PREFIX` are the words of the API,** because the contract has no code for them. `tests/repo/src/api-error-words.test.ts` compares them.
- **An aborted request throws the reason of its signal,** as `fetch` does, and not an error of Axios.
- **There is no time limit** (`timeout: 0`). A command that is given up may still have run, so a limit needs words of its own.

Conventions: [frontend architecture](../../../../../docs/frontend-architecture.md).
