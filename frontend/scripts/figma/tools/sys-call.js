// usage: node sys-call.js <out.js> <screenFrameId...> [--nostyle=<id,id>]
// Writes a use_figma script that applies the design system (sys-rt.js) to the given screen frames.
// Run gen-system.js first; upload the result with loader.sh and run it with run-loader.js.
const fs = require('fs');
const [out, ...rest] = process.argv.slice(2);
const ids = rest.filter((a) => !a.startsWith('--'));
const nostyle = (rest.find((a) => a.startsWith('--nostyle=')) || '--nostyle=').slice(10).split(',').filter(Boolean);
const S = JSON.parse(fs.readFileSync(__dirname + '/../sys/system.json', 'utf8'));
const rt = fs.readFileSync(__dirname + '/sys-rt.js', 'utf8');
fs.writeFileSync(out, `const TT=${JSON.stringify(S.toneTints)};const IDS=${JSON.stringify(ids)};const NOSTYLE=${JSON.stringify(nostyle)};\n${rt}\nreturn await apply();`);
console.log(out, fs.statSync(out).size, 'bytes,', ids.length, 'screens');
