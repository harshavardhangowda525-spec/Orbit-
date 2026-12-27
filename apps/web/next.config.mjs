import { fileURLToPath } from 'node:url';

const sharedSrc = fileURLToPath(new URL('../../packages/shared/src/index.ts', import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  // Compile the shared package from its ES module source so unused parts
  // (phone metadata, templates, plans) are tree-shaken out of the browser bundle.
  webpack(config) {
    config.resolve.alias['@orbit/shared$'] = sharedSrc;
    return config;
  },
  reactStrictMode: true,
  // The dev-only corner badge sits over the Ask Orbit button; hide it so local runs match production.
  devIndicators: false,
  poweredByHeader: false,
  transpilePackages: ['@orbit/shared'],
  // Preview/hosting behind one address: /api/* is forwarded to the API server.
  async rewrites() {
    const target = process.env.API_PROXY_TARGET;
    return target ? [{ source: '/api/:path*', destination: `${target}/:path*` }] : [];
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(), microphone=(self)' },
        ],
      },
    ];
  },
};
export default nextConfig;
