import type { Metadata } from 'next';

// The upload flow stays reachable while the home page waits for 2026 to finish
export const metadata: Metadata = {
  title: 'Make your Wrapped',
  robots: { index: false },
};

export default function MakeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
