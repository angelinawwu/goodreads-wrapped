// Solid-paint opacities for every built screen, from its tree, keyed by Figma screen name.
const fs = require('fs');
const dir = __dirname + '/..';
const out = {};
const trees = {};
for (const d of ['out', 'out2']) for (const f of fs.readdirSync(`${dir}/${d}`)) if (f.endsWith('-tree.json')) { const t = JSON.parse(fs.readFileSync(`${dir}/${d}/${f}`, 'utf8')); trees[t.name] = t; }
for (const [name, tree] of Object.entries(trees)) {
  const list = [];
  tree.sheets.forEach((s, si) => {
    const walk = (n, path) => {
      const seen = {};
      for (const k of n.kids || []) {
        const nth = (seen[k.name] = (seen[k.name] ?? -1) + 1);
        const p = [...path, [k.name, nth]];
        if (k.fills && k.k !== 'frame') { const o = k.fills.filter((f) => f.type === 'SOLID').map((f) => f.opacity ?? 1); if (o.length) list.push([si, p, o]); }
        if (k.k === 'group') walk(k, p);
      }
    };
    walk(s, []);
  });
  out[name] = { ops: tree.sheets.map((s) => s.opacity ?? 1), list };
}
fs.writeFileSync(`${dir}/sys/repair-all.json`, JSON.stringify(out));
console.log(Object.keys(out).length, 'screens', fs.statSync(`${dir}/sys/repair-all.json`).size, 'bytes');
