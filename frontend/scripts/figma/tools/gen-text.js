// Finds every text mark set in Aktura/Avestrava, rebuilds its tree with live fonts, and writes
// one patch per screen: [{ sheet: index among sheet frames, sheetName, path: [[name, nth]...], node }]
const fs = require('fs');
const { execFileSync } = require('child_process');
const LIVE = new Set(['aktura', 'avestrava']);
const out = {};
for (const file of process.argv.slice(2)) {
  const spec = JSON.parse(fs.readFileSync(file, 'utf8'));
  for (const sc of spec.screens) {
    const hits = [];
    sc.sheets.forEach((s, si) => {
      for (const m of s.marks) if (m.type === 'text' && (LIVE.has(m.font) || (m.spans || []).some((sp) => LIVE.has(sp.font)))) hits.push({ si, m });
    });
    if (!hits.length) continue;
    execFileSync('node', [__dirname + '/build.js', file, sc.id, __dirname + '/../out2', '0', '0']);
    const tree = JSON.parse(fs.readFileSync(`${__dirname}/../out2/${sc.id}-tree.json`, 'utf8'));
    const patches = [];
    for (const { si, m } of hits) {
      const sheet = tree.sheets[si];
      // path through frame > (Paper bool) > node, counting same-named siblings
      const find = (n, path) => {
        const kids = n.kids || [];
        const seen = {};
        for (const k of kids) {
          const nth = (seen[k.name] = (seen[k.name] ?? -1) + 1);
          if (k.name === m.name && (k.k === 'text' || k.k === 'group')) return { path: [...path, [k.name, nth]], node: k };
          if (k.k === 'bool') { const r = find(k, [...path, [k.name, nth]]); if (r) return r; }
        }
        return null;
      };
      const r = find(sheet, []);
      if (!r) { console.error('not found', sc.name, m.name); continue; }
      patches.push({ sheet: si, sheetName: sheet.name, sheen: sheet.sheen, ...r });
    }
    out[sc.name] = patches;
  }
}
fs.writeFileSync(__dirname + '/../out2/text-patches.json', JSON.stringify(out));
console.log(Object.entries(out).map(([k, v]) => `${k}: ${v.length}`).join('\n'));
