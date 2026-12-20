import type { Metadata } from 'next';
import type { ReactNode } from 'react';

import './globals.css';

export const metadata: Metadata = {
  title: 'StePay · Confidential EV charging payments',
  description: 'Encrypted tariffs, encrypted energy readings and encrypted settlement on BNB Chain with Zama FHE.',
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
