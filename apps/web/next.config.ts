import type { NextConfig } from 'next';

const apiOrigin = new URL(process.env.CASELENS_API_ORIGIN ?? 'http://127.0.0.1:4000').origin;

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins: ['127.0.0.1'],
  rewrites: () =>
    Promise.resolve([
      {
        source: '/api/:path*',
        destination: `${apiOrigin}/api/:path*`,
      },
    ]),
};

export default nextConfig;
