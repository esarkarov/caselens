/**
 * Runs before the app's own modules.
 *
 * Zod decides when it builds each schema whether to compile parsers with `new Function`, probing
 * for it first; the policy refuses that and reports every probe. Zod keeps this setting on one
 * object shared by every copy of it.
 *
 * The scroll lock of Radix `Dialog` (`shared/ui/modal.tsx`) adds a style element and stamps it with
 * the nonce in `__webpack_nonce__`, which Turbopack leaves to the global scope. The nonce is the
 * one Next.js put on its own scripts.
 */
const scope = globalThis as typeof globalThis & {
  __zod_globalConfig?: { jitless?: boolean };
  __webpack_nonce__?: string;
};
(scope.__zod_globalConfig ??= {}).jitless = true;

const nonce = document.querySelector<HTMLScriptElement>('script[nonce]')?.nonce;
if (nonce) scope.__webpack_nonce__ = nonce;
