#!/bin/bash
# batch.sh <uuidfile> id:x:y ...   consumes uuids in order; stops when not enough left
cd "$(dirname "$0")"
mapfile_=$1; shift
uu=($(cat $mapfile_ | grep -oE '[0-9a-f]{8}-[0-9a-f-]{27}'))
p=0
for spec in "$@"; do
  IFS=: read id x y <<< "$spec"
  n=$(node -e "console.log(JSON.parse(require('fs').readFileSync('../out/$id-svgs.json')).length)")
  node -e "
const fs=require('fs');const t=JSON.parse(fs.readFileSync('../out/$id-tree.json'));let c=1,z=0;for(const s of t.sheets){const k=JSON.stringify(s).length;if(z&&z+k>40000){c++;z=0}z+=k}console.log(c)" > /tmp/nc_$$
  nc=$(cat /tmp/nc_$$)
  need=$((n+nc))
  if [ $((p+need)) -gt ${#uu[@]} ]; then echo "SKIP $id (need $need, have $(( ${#uu[@]}-p )))"; continue; fi
  ./go.sh $id $x $y "${uu[@]:$p:$need}" 2>&1 | grep -E "LOADER|fail|remaining"
  p=$((p+need))
done
echo "used $p of ${#uu[@]}"
