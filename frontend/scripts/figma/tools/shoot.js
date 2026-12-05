const { chromium } = require('playwright-core');
const ids = process.argv.slice(2);
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 0.5 });
  for (const id of ids) {
    const [sid, w, h] = id.split(':');
    const p = await ctx.newPage();
    await p.setViewportSize({ width: +w || 1080, height: +h || 1920 });
    await p.goto(`http://localhost:3000/cutout/play?screen=${sid}&still&outside`, { waitUntil: 'networkidle' });
    await p.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `../shots/studio-${sid}.png` });
    await p.close();
  }
  await b.close();
})();
