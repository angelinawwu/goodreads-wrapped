const { chromium } = require('playwright-core');
const fs = require('fs');
const ids = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  await p.goto(`http://localhost:3000/figma-spec?screens=${ids}${process.argv[4] ? "&" + process.argv[4] : ""}`);
  await p.waitForFunction(() => window.__spec, null, { timeout: 110000 });
  const spec = await p.evaluate(() => window.__spec);
  for (const [k, v] of Object.entries(spec.textures)) fs.writeFileSync(`../spec/tex-${k}.png`, Buffer.from(v.split(',')[1], 'base64'));
  delete spec.textures;
  fs.writeFileSync(process.argv[3], JSON.stringify(spec));
  await b.close();
})();
