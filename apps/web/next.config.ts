import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

const apiOrigin = new URL(process.env.CASELENS_API_ORIGIN ?? 'http://127.0.0.1:4000').origin;

const PAGE_EXTENSIONS = ['tsx', 'ts', 'jsx', 'js'];
const DEV_ONLY_PAGE_EXTENSIONS = ['dev.tsx'];

/** Browser features the app does not use; none may be used by the page or a frame. */
const DISABLED_FEATURES = [
  'accelerometer',
  'autoplay',
  'camera',
  'display-capture',
  'encrypted-media',
  'fullscreen',
  'geolocation',
  'gyroscope',
  'hid',
  'magnetometer',
  'microphone',
  'midi',
  'payment',
  'picture-in-picture',
  'publickey-credentials-get',
  'screen-wake-lock',
  'serial',
  'usb',
  'xr-spatial-tracking',
];

/** Every web response but `/api`, which the API answers with its own headers. */
const SECURITY_HEADERS = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: DISABLED_FEATURES.map((name) => `${name}=()`).join(', ') },
];

export function pageExtensionsFor(phase: string): string[] {
  return phase === PHASE_DEVELOPMENT_SERVER
    ? [...DEV_ONLY_PAGE_EXTENSIONS, ...PAGE_EXTENSIONS]
    : PAGE_EXTENSIONS;
}

export default function nextConfig(phase: string): NextConfig {
  return {
    reactStrictMode: true,
    poweredByHeader: false,
    allowedDevOrigins: ['127.0.0.1'],
    pageExtensions: pageExtensionsFor(phase),
    compiler: {
      defineServer: { CASELENS_DEVELOPMENT_SERVER: phase === PHASE_DEVELOPMENT_SERVER },
    },
    headers: () => Promise.resolve([{ source: '/((?!api/).*)', headers: SECURITY_HEADERS }]),
    rewrites: () =>
      Promise.resolve([
        {
          source: '/api/:path*',
          destination: `${apiOrigin}/api/:path*`,
        },
      ]),
  };
}
