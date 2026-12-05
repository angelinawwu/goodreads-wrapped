// usage: node emit.js outDir screenId x y  (reads <id>-tree.json and <id>-map.json)
const fs = require('fs');
const [, , outDir, id, x, y, sectionName = 'Cutout Studio'] = process.argv;
const tree = JSON.parse(fs.readFileSync(`${outDir}/${id}-tree.json`, 'utf8'));
const map = JSON.parse(fs.readFileSync(`${outDir}/${id}-map.json`, 'utf8'));
const RUNTIME = fs.readFileSync(__dirname + '/runtime.js', 'utf8');
const BUDGET = 40000;
const calls = [];
let batch = [], size = 0, from = 0;
tree.sheets.forEach((s, i) => {
  const z = JSON.stringify(s).length;
  if (batch.length && size + z > BUDGET) { calls.push({ from, sheets: batch }); batch = []; size = 0; from = i; }
  batch.push(s); size += z;
});
calls.push({ from, sheets: batch });
calls.forEach((c, i) => {
  const used = {};
  JSON.stringify(c).replace(/"svg":"([^"]+)"/g, (m, k) => (used[k] = map[k]));
  const head = `const SECTION=${JSON.stringify(sectionName)};const SCREEN=${JSON.stringify({ name: tree.name, w: tree.w, h: tree.h, bg: tree.bg, x: +x, y: +y })};const MAP=${JSON.stringify(used)};\n`;
  fs.writeFileSync(`${outDir}/${id}-call${i}.js`, head + RUNTIME + `\nreturn await main(${JSON.stringify(c)});`);
});
console.log(calls.length, 'calls', calls.map((c, i) => fs.statSync(`${outDir}/${id}-call${i}.js`).size));
