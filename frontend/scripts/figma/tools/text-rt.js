async function patchText(P) {
  const sec = figma.currentPage.findChild((n) => n.type === 'SECTION' && n.name === 'Cutout Studio');
  const fonts = new Set();
  for (const ps of Object.values(P)) for (const p of ps) fontsOf(p.node, fonts);
  await Promise.all([...fonts].map((f) => figma.loadFontAsync(JSON.parse(f))));
  const done = [], miss = [];
  for (const [screen, ps] of Object.entries(P)) {
    const fr = sec.findChild((n) => n.type === 'FRAME' && n.name === screen);
    if (!fr) { miss.push(screen); continue; }
    const sheets = fr.children.filter((n) => n.type === 'FRAME');
    for (const p of ps) {
      const sh = sheets[p.sheet];
      if (!sh || sh.name !== p.sheetName) { miss.push(screen + ' / sheet ' + p.sheetName); continue; }
      // existing old text nodes may load fonts lazily; walk the path
      let parent = sh, old = null;
      for (let i = 0; i < p.path.length; i++) {
        const [name, nth] = p.path[i];
        const m = parent.children.filter((c) => c.name === name)[nth];
        if (!m) { old = null; break; }
        if (i === p.path.length - 1) old = m; else parent = m;
      }
      if (!old) { miss.push(screen + ' / ' + p.path.map((x) => x[0]).join('>')); continue; }
      SHEEN = p.sheen;
      const idx = parent.children.indexOf(old);
      const n = await mk(p.node, parent);
      parent.insertChild(idx, n);
      old.remove();
      done.push(n.id);
    }
  }
  return { done: done.length, ids: done, miss };
}
