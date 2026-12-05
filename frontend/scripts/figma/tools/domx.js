// Walks the player's chrome (everything but the slide itself) into boxes and text runs.
const { chromium } = require('playwright-core');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
  await p.goto('http://localhost:3000/cutout/play', { waitUntil: 'networkidle' });
  await p.addStyleTag({ content: 'nextjs-portal{display:none!important}' });
  await p.waitForTimeout(3000);
  const out = await p.evaluate(() => {
    const nodes = [];
    const px = (v) => parseFloat(v) || 0;
    const visible = (cs) => cs.display !== 'none' && cs.visibility !== 'hidden';
    function clipOf(el) { // nearest scrolling/clipping ancestor box
      for (let a = el.parentElement; a; a = a.parentElement) {
        const cs = getComputedStyle(a);
        if (/(auto|scroll|hidden)/.test(cs.overflowY) && a.tagName !== 'BODY' && a.tagName !== 'HTML') return a;
      }
      return null;
    }
    let id = 0; const ids = new Map();
    const idOf = (el) => { if (!ids.has(el)) ids.set(el, ++id); return ids.get(el); };
    function walk(el, depth) {
      const cs = getComputedStyle(el);
      if (!visible(cs)) return;
      if (el.className && String(el.className).includes('table')) return; // the slide: built from the screen itself
      const r = el.getBoundingClientRect();
      const clip = clipOf(el);
      let eo = 1; for (let a = el; a; a = a.parentElement) eo *= +getComputedStyle(a).opacity;
      const rec = { eo, id: idOf(el), tag: el.tagName, cls: String(el.className || '').replace(/_[a-z0-9]+__/gi, '.').slice(0, 60), x: r.x, y: r.y, w: r.width, h: r.height, depth,
        bg: cs.backgroundColor, bc: cs.borderTopColor, bw: px(cs.borderTopWidth), br: px(cs.borderTopLeftRadius), sh: cs.boxShadow, op: +cs.opacity,
        clip: clip ? idOf(clip) : 0, scrolls: /(auto|scroll)/.test(cs.overflowY), sw: el.scrollWidth, shh: el.scrollHeight, texts: [] };
      for (const c of el.childNodes) {
        if (c.nodeType === 3 && c.textContent.trim()) {
          const rg = document.createRange(); rg.selectNodeContents(c); const tr = rg.getBoundingClientRect();
          rec.texts.push({ t: c.textContent.replace(/\s+/g, ' ').trim(), x: tr.x, y: tr.y, w: tr.width, h: tr.height, ff: cs.fontFamily, fs: px(cs.fontSize), fw: cs.fontWeight, ls: cs.letterSpacing, lh: cs.lineHeight, color: cs.color, tt: cs.textTransform, op: +cs.opacity });
        }
      }
      nodes.push(rec);
      for (const c of el.children) walk(c, depth + 1);
    }
    walk(document.body, 0);
    return nodes;
  });
  require('fs').writeFileSync('../spec/story-dom.json', JSON.stringify(out));
  console.log(out.length, out.filter(n => n.texts.length).length);
  const sc = out.filter(n => n.scrolls); console.log(JSON.stringify(sc.map(n => [n.id, n.cls, n.x, n.y, n.w, n.h, n.shh])));
  await b.close();
})();
