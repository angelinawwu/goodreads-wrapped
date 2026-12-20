/**
 * A hand-off page that sends phones on to Goodreads' export page in the browser.
 *
 * Goodreads claims nearly every path on its domain for its app (iOS universal links,
 * Android app links), and a tap on a link to it opens the app, where the export only shows
 * in a viewer and never reaches Files. In the browser it downloads like any file. Both
 * systems only hand a link to an app when the user taps it, so the tap lands here, on our
 * own domain, and this page moves on to Goodreads by script once it has loaded: a
 * navigation with no tap behind it, which stays in the browser.
 */
const EXPORT_URL = 'https://www.goodreads.com/review/import';

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<title>Opening Goodreads…</title>
<style>
  :root { color-scheme: light; }
  body {
    margin: 0; min-height: 100dvh; display: grid; place-items: center;
    font: 16px/1.5 system-ui, -apple-system, sans-serif; color: #2b2118; background: #f4ecdf;
  }
  main { max-width: 22rem; padding: 1.5rem; text-align: center; }
  h1 { font-size: 1.125rem; margin: 0 0 .5rem; }
  p { margin: 0 0 .75rem; color: #5e5040; font-size: .9375rem; }
  a { color: inherit; }
</style>
</head>
<body>
<main>
  <h1>Opening Goodreads in your browser…</h1>
  <p>Sign in if Goodreads asks, then tap Export Library.</p>
  <p>Not moving? Press and hold <a href="${EXPORT_URL}">this link</a> and open it in a new tab.</p>
</main>
<script>
  // After load and a beat, so the navigation can't ride on the tap that opened this page
  addEventListener('load', function () {
    setTimeout(function () { location.replace(${JSON.stringify(EXPORT_URL)}); }, 400);
  });
</script>
</body>
</html>`;

export function GET() {
  return new Response(html, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'public, max-age=3600',
      'X-Robots-Tag': 'noindex',
    },
  });
}
