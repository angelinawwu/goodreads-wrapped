'use client';

import dynamic from 'next/dynamic';

// Measuring the book's type needs a canvas: nothing to render on the server
const Devices = dynamic(() => import('./Devices'), { ssr: false, loading: () => <div style={{ minHeight: '100dvh', background: '#141210' }} /> });

export default function DevicesClient() {
  return <Devices />;
}
