'use client';

import dynamic from 'next/dynamic';

// Wallets, IndexedDB and the FHE WASM runtime exist only in the browser, so the app is never server-rendered.
const ClientApp = dynamic(() => import('@/components/ClientApp').then((m) => m.ClientApp), {
  ssr: false,
  loading: () => <p className="page muted">Loading…</p>,
});

export default function Page() {
  return <ClientApp />;
}
