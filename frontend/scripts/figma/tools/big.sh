#!/bin/bash
# big.sh <uuidfile> id:x:y ... : like batch.sh, but uploads a screen's SVGs across several uuid batches (map persists)
cd "$(dirname "$0")"
uu=($(grep -oE '[0-9a-f]{8}-[0-9a-f-]{27}' $1)); shift; p=0
for spec in "$@"; do
  IFS=: read id x y <<< "$spec"
  left=$(node -e "const fs=require('fs');const s=JSON.parse(fs.readFileSync('../out/$id-svgs.json'));const m=fs.existsSync('../out/$id-map.json')?JSON.parse(fs.readFileSync('../out/$id-map.json')):{};console.log(s.filter(k=>!m[k]).length)")
  have=$(( ${#uu[@]}-p )); [ $have -le 0 ] && break
  n=$(( left<have ? left : have ))
  if [ $n -gt 0 ]; then node upload.js ../out $id "${uu[@]:$p:$n}" | grep -E "fail|uploaded" | cut -c1-60; p=$((p+n)); left=$((left-n)); fi
  [ $left -gt 0 ] && { echo "PARTIAL $id left $left"; break; }
  [ -f ../out/$id.done ] && continue
  rm -f ../out/$id-call*.js; node emit.js ../out $id $x $y >/dev/null
  nc=$(ls ../out/$id-call*.js | wc -l); [ $(( ${#uu[@]}-p )) -lt $nc ] && { echo "NEED loaders $id"; break; }
  for f in ../out/$id-call*.js; do
    b64=$(node -e "const s=require('fs').readFileSync('$f','utf8').replace(/[\u0080-￿]/g,c=>'\\\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));process.stdout.write(Buffer.from(s).toString('base64'))")
    printf '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><text x="0" y="10" font-size="4">%s</text></svg>' "$b64" > $f.svg
    r=$(curl -s -X POST -F "file=@$f.svg;type=image/svg+xml" "https://mcp.figma.com/mcp/upload/${uu[$p]}/submit?currentPageId=0%3A1"); p=$((p+1))
    echo "LOADER $f $(echo $r | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.placedOnNodeId||s)})")"
  done
  touch ../out/$id.done
done
echo "used $p of ${#uu[@]}"
