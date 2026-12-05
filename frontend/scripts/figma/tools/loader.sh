#!/bin/bash
# loader.sh <jsfile> <uuid> : uploads a script as a loader svg, prints its node id
f=$1
b64=$(node -e "const s=require('fs').readFileSync('$f','utf8').replace(/[\u0080-￿]/g,c=>'\\\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'));process.stdout.write(Buffer.from(s).toString('base64'))")
printf '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="20"><text x="0" y="10" font-size="4">%s</text></svg>' "$b64" > $f.svg
r=$(curl -s -X POST -F "file=@$f.svg;type=image/svg+xml" "https://mcp.figma.com/mcp/upload/$2/submit?currentPageId=0%3A1")
echo "LOADER $f $(echo $r | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);console.log(j.placedOnNodeId||s)})")"
