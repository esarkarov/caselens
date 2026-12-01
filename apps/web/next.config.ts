import type { NextConfig } from 'next';
import { PHASE_DEVELOPMENT_SERVER } from 'next/constants';

const apiOrigin = new URL(process.env.CASELENS_API_ORIGIN ?? 'http://127.0.0.1:4000').origin;

const PAGE_EXTENSIONS = ['tsx', 'ts', 'jsx', 'js'];
const DEV_ONLY_PAGE_EXTENSIONS = ['dev.tsx'];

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
    rewrites: () =>
      Promise.resolve([
        {
          source: '/api/:path*',
          destination: `${apiOrigin}/api/:path*`,
        },
      ]),
  };
}
