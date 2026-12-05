// Paste into a use_figma call (with the loader's node id) to run a script uploaded by loader.sh / go.sh.
// The script travels as base64 inside an SVG <text>, so it isn't capped by use_figma's 50 KB code limit.
async function run(id) {
  const L = await figma.getNodeByIdAsync(id);
  const t = L.type === 'TEXT' ? L : L.findOne((n) => n.type === 'TEXT');
  const bytes = figma.base64Decode(t.characters.replace(/\s/g, ''));
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
  L.remove();
  const AF = Object.getPrototypeOf(async function () {}).constructor;
  return await new AF(s)();
}
return await run('LOADER_NODE_ID');
