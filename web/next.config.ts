import type { NextConfig } from 'next';

const api = process.env.API_URL || 'http://localhost:4100';

const config: NextConfig = {
  poweredByHeader: false,
  // The browser only talks to this site, so the session cookie stays first-party.
  rewrites: async () => [{ source: '/api/:path*', destination: `${api}/api/:path*` }],
  headers: async () => [
    {
      source: '/((?!api/).*)',
      headers: [
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    },
  ],
};
export default config;
