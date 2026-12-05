#!/bin/bash
# gwq.sh <uuidfile> : builds queued screens with the given upload urls, drops finished ones from the queue
cd "$(dirname "$0")"
out=$(./batch.sh $1 $(cat ../gw-queue.txt | tr '\n' ' '))
echo "$out" | grep -E "LOADER|STOP|used|fail"
done=$(echo "$out" | grep LOADER | sed -E 's|.*out/(.*)-call[0-9]+\.js.*|\1|' | sort -u)
for d in $done; do grep -v "^$d:" ../gw-queue.txt > ../gw-queue.tmp; mv ../gw-queue.tmp ../gw-queue.txt; done
echo "queue left: $(wc -l < ../gw-queue.txt)"
echo "IDS $(echo "$out" | grep LOADER | awk '{print $3}' | paste -sd, -)"
