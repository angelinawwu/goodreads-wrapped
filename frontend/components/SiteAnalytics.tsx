'use client';

import { Analytics, type BeforeSendEvent } from '@vercel/analytics/next';

/**
 * Vercel Analytics sends the whole address, # and all, and a shared Wrapped's
 * address holds the Wrapped itself. Everything after the # stays in the browser.
 */
const withoutHash = (event: BeforeSendEvent) => ({ ...event, url: event.url.split('#')[0] });

export default function SiteAnalytics() {
  return <Analytics beforeSend={withoutHash} />;
}
