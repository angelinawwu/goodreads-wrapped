// usage: node upload.js outDir screenId uuid1 uuid2 ...   (uploads svgs in order, merges into <id>-map.json)
const fs = require('fs');
const [, , outDir, id, ...uuids] = process.argv;
const svgs = JSON.parse(fs.readFileSync(`${outDir}/${id}-svgs.json`, 'utf8'));
const mapFile = `${outDir}/${id}-map.json`;
const map = fs.existsSync(mapFile) ? JSON.parse(fs.readFileSync(mapFile, 'utf8')) : {};
const todo = svgs.filter((k) => !map[k]).slice(0, uuids.length);
(async () => {
  await Promise.all(todo.map(async (k, i) => {
    const fd = new FormData();
    fd.append('file', new Blob([fs.readFileSync(`${outDir}/svg/${k}.svg`)], { type: 'image/svg+xml' }), `${k}.svg`);
    for (let attempt = 0; attempt < 3; attempt++) {
      const r = await fetch(`https://mcp.figma.com/mcp/upload/${uuids[i]}/submit?currentPageId=0%3A1`, { method: 'POST', body: fd });
      const j = await r.json().catch(() => ({}));
      if (j.success) { map[k] = j.placedOnNodeId || j.nodeId || j.rootNodeId || JSON.stringify(j); return; }
      console.log('fail', k, r.status, JSON.stringify(j).slice(0, 200));
      break;
    }
  }));
  fs.writeFileSync(mapFile, JSON.stringify(map));
  console.log('uploaded', todo.length, 'remaining', svgs.filter((k) => !map[k]).length, JSON.stringify(map).slice(0, 300));
})();
