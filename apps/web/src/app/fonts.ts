import localFont from 'next/font/local';

/**
 * Self-hosted, unchanged copies (`apps/web/fonts`, OFL-1.1, licence beside each). Served from the
 * app's own origin under `font-src 'self'`. The files hold Western European letters only; others
 * show in the fallback.
 */
export const sans = localFont({
  src: '../../fonts/schibsted-grotesk/schibsted-grotesk-latin-wght-normal.woff2',
  weight: '400 900',
  style: 'normal',
  display: 'swap',
  adjustFontFallback: 'Arial',
  fallback: ['system-ui', 'sans-serif'],
  variable: '--font-schibsted',
});

/** For ids only. Not preloaded: most pages show few ids. */
export const mono = localFont({
  src: [
    { path: '../../fonts/ibm-plex-mono/IBMPlexMono-Regular-Latin1.woff2', weight: '400' },
    { path: '../../fonts/ibm-plex-mono/IBMPlexMono-Medium-Latin1.woff2', weight: '500' },
  ],
  style: 'normal',
  display: 'swap',
  adjustFontFallback: false,
  fallback: ['ui-monospace', 'monospace'],
  preload: false,
  variable: '--font-plex-mono',
});
