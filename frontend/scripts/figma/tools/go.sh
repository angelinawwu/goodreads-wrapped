#!/bin/bash
# go.sh <screenId> <x> <y> <uuid...> : upload svgs, emit calls, upload loaders; prints loader node ids
id=$1; x=$2; y=$3; shift 3
cd "$(dirname "$0")"
rm -f ../out/$id-map.json  # a rebuild replaces the screen, and the vectors from any earlier upload go with it
n=$(node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('../out/$id-svgs.json'));const m=fs.existsSync('../out/$id-map.json')?JSON.parse(fs.readFileSync('../out/$id-map.json')):{};console.log(s.filter(k=>!m[k]).length)")
node upload.js ../out $id "${@:1:$n}" >&2 || exit 1
rm -f ../out/$id-call*.js
node emit.js ../out $id $x $y >&2
rest=("${@:$((n+1))}"); i=0
for f in ../out/$id-call*.js; do
  b64=$(node -e "const s=require('fs').readFileSync('$f','utf8').replace(/[\u0080-￿]/g,c=>'\\\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));process.stdout.write(Buffer.from(s).toString('base64'))")
  printf '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><text x="0" y="10" font-size="4">%s</text></svg>' "$b64" > $f.svg
  r=$(curl -s -X POST -F "file=@$f.svg;type=image/svg+xml" "https://mcp.figma.com/mcp/upload/${rest[$i]}/submit?currentPageId=0%3A1")
  echo "LOADER $f $(echo $r | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.placedOnNodeId||s)})")"
  i=$((i+1))
done
