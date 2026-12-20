import { existsSync, readFileSync } from 'node:fs';

import type { NextConfig } from 'next';

// Contract addresses come from the deploy script's output at build time. A network without a deployment
// file is shown as "not deployed"; deployments/localhost.json exists only on a developer's machine.
const DEPLOYMENT_FILES = { 97: 'bsc-testnet.json', 31337: 'localhost.json' };

function readDeployments(): Record<string, unknown> {
  const deployments: Record<string, unknown> = {};
  for (const [chainId, file] of Object.entries(DEPLOYMENT_FILES)) {
    const url = new URL(`../deployments/${file}`, import.meta.url);
    if (existsSync(url)) deployments[chainId] = JSON.parse(readFileSync(url, 'utf8'));
  }
  return deployments;
}

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'no-referrer' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
];

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_STEPAY_DEPLOYMENTS: JSON.stringify(readDeployments()),
  },
  headers: async () => [{ source: '/(.*)', headers: securityHeaders }],
};

export default nextConfig;
