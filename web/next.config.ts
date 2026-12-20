import { existsSync, readFileSync } from 'node:fs';

import type { NextConfig } from 'next';

// `npm run build:static` sets EGEPAY_STATIC_EXPORT: a static export served under EGEPAY_BASE_PATH (/egepay on
// www.egerobotics.com), without the local development chain.
const staticExport = process.env.EGEPAY_STATIC_EXPORT === '1';
const basePath = process.env.EGEPAY_BASE_PATH ?? '';

// Contract addresses come from the deploy script's output at build time. A network without a deployment
// file is shown as "not deployed"; deployments/localhost.json exists only on a developer's machine.
const DEPLOYMENT_FILES: Record<string, string> = staticExport
  ? { 97: 'bsc-testnet.json' }
  : { 97: 'bsc-testnet.json', 31337: 'localhost.json' };

function readDeployments(): Record<string, unknown> {
  const deployments: Record<string, unknown> = {};
  for (const [chainId, file] of Object.entries(DEPLOYMENT_FILES)) {
    const url = new URL(`../deployments/${file}`, import.meta.url);
    if (existsSync(url)) deployments[chainId] = JSON.parse(readFileSync(url, 'utf8'));
  }
  return deployments;
}

// Served by `next start` (development and e2e). The static export gets the same headers from nginx
// (deploy/nginx-egepay.conf).
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_EGEPAY_DEPLOYMENTS: JSON.stringify(readDeployments()),
    NEXT_PUBLIC_EGEPAY_LOCAL_CHAIN: staticExport ? '' : '1',
  },
  ...(staticExport
    ? { output: 'export', basePath, trailingSlash: true }
    : { headers: async () => [{ source: '/(.*)', headers: securityHeaders }] }),
};

export default nextConfig;
