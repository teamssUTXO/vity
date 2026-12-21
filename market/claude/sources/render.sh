#!/usr/bin/env bash
# The whole film: five parts rendered side by side, put end to end under the music.
#   bash render.sh musique.wav ../vity-plus-tard.mp4
set -e
cd "$(dirname "$0")"
mkdir -p frames
TOTAL=6636 PARTS=5 pids=()
rm -f frames/part-*.mp4 frames/list.txt
for ((i = 0; i < PARTS; i++)); do
  node render.mjs part $((TOTAL * i / PARTS)) $((TOTAL * (i + 1) / PARTS)) frames/part-$i.mp4 & pids+=($!)
  echo "file 'part-$i.mp4'" >> frames/list.txt
done
for p in "${pids[@]}"; do wait "$p"; done
ffmpeg -v error -y -f concat -safe 0 -i frames/list.txt -i "$1" -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -movflags +faststart \
  -metadata title="vity : « Plus tard »" -metadata comment="Musique : Werq, Kevin MacLeod (incompetech.com), CC BY 4.0" "$2"
