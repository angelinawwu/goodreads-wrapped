// Puts solid-paint opacities back from the build trees (R), honouring translucent sheets:
// paper, sheer and pressed layers fade with the stock; printed ink by (1 + op) / 2.
const SHEER = { 'Soft spot · Folio · lace heart': 0.67, '5 star reads': 0.5 };
const ALIAS = { 'Story slide · Hook · Nouveau (Phone 390×844)': '114:48' };
async function repair() {
  const sec = await figma.getNodeByIdAsync('98:8');
  const r4 = (v) => Math.round(v * 1e4) / 1e4;
  const setSolids = (paints, o, k) => { let i = 0; return paints.map((p) => (p.type === 'SOLID' ? { ...p, opacity: r4((o[Math.min(i++, o.length - 1)] ?? 1) * k) } : p)); };
  const pressed = (c) => (c.effects || []).some((e) => e.type === 'INNER_SHADOW') || ('children' in c && c.type !== 'BOOLEAN_OPERATION' && c.children.some(pressed));
  let fixed = 0; const miss = [];
  for (const [name, { ops, list }] of Object.entries(R)) {
    const scr = ALIAS[name] ? await figma.getNodeByIdAsync(ALIAS[name]) : sec.findChild((n) => n.type === 'FRAME' && n.name === name);
    if (!scr) { miss.push(name); continue; }
    const fonts = new Set();
    for (const t of scr.findAllWithCriteria({ types: ['TEXT'] })) for (const f of t.getRangeAllFontNames(0, t.characters.length)) fonts.add(JSON.stringify(f));
    await Promise.all([...fonts].map((f) => figma.loadFontAsync(JSON.parse(f))));
    const sheets = scr.children.filter((c) => c.type === 'FRAME');
    for (const [si, path, o] of list) {
      const op = ops[si];
      let n = sheets[si], top = null;
      for (const [nm, k] of path) { n = n && n.children.filter((c) => c.name === nm)[k]; if (!top) top = n; }
      if (!n) { miss.push(name + ' > ' + path.map((x) => x[0]).join('>')); continue; }
      const k = op === 1 ? 1 : top.name.startsWith('Paper') || pressed(top) ? op : (1 + op) / 2;
      if (n.fills === figma.mixed) for (const s of n.getStyledTextSegments(['fills'])) n.setRangeFills(s.start, s.end, setSolids(s.fills, o, k));
      else n.fills = setSolids(n.fills, o, k);
      fixed++;
    }
    if (SHEER[name]) for (const [si, F] of sheets.entries()) { const sh = F.children.find((c) => c.name === 'Paper · sheer'); if (sh) { sh.fills = setSolids(sh.fills, [SHEER[name]], ops[si]); fixed++; } }
  }
  return { fixed, miss };
}
