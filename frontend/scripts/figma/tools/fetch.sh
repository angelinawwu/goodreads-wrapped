#!/bin/bash
# fetch.sh id=assetuuid ... : downloads Figma screenshot urls to shots/figma-<id>.png
cd "$(dirname "$0")/.."
for p in "$@"; do id=${p%%=*}; u=${p#*=}; curl -sfL -o shots/figma-$id.png "https://www.figma.com/api/mcp/asset/$u.png" || echo "fail $id"; done
