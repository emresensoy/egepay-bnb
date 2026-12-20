'use client';

import { Providers } from '@/providers';

import { App } from './App';

export function ClientApp() {
  return (
    <Providers>
      <App />
    </Providers>
  );
}
