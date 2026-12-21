#!/usr/bin/env bash
# The whole film: its frames in parts made at the same time, then the music.
#   bash render.sh musique.wav ../vity-plus-tard-v2     vity-plus-tard-v2.mp4 in 4K, and vity-plus-tard-v2-1080p.mp4
#   SCALE=1 bash render.sh musique.wav essai            only essai.mp4, in 1080p, to look at
#   KEEP=1 bash render.sh …                             the same frames as last time, encoded again
set -euo pipefail
cd "$(dirname "$0")"
MUSIC=$1 OUT=$2
export SCALE=${SCALE:-2} FRAMES=6636 PARTS=${PARTS:-24}
part() { node render.mjs part $(($1 * FRAMES / PARTS)) $((($1 + 1) * FRAMES / PARTS)) "frames/$(printf %02d "$1").mp4" "--scale=$SCALE"; }
export -f part
if [ -z "${KEEP:-}" ]; then
  rm -rf frames && mkdir -p frames
  seq 0 $((PARTS - 1)) | xargs -P "${JOBS:-4}" -I{} bash -c 'part {}'
fi
for f in frames/??.mp4; do echo "file '$(basename "$f")'"; done > frames/list.txt
# deliver OUT CRF FILTER
deliver() {
  ffmpeg -v error -y -f concat -safe 0 -i frames/list.txt -i "$MUSIC" -map 0:v -map 1:a \
    -vf "$3,setparams=range=tv:color_primaries=bt709:color_trc=bt709:colorspace=bt709" \
    -c:v libx264 -preset slow -crf "$2" -x264-params aq-mode=3 -profile:v high -pix_fmt yuv420p \
    -c:a aac -b:a 320k -movflags +faststart \
    -metadata title="vity : « Plus tard »" -metadata comment="Musique : « Werq », Kevin MacLeod (incompetech.com), CC BY 4.0" "$1"
}
if [ "$SCALE" = 1 ]; then deliver "$OUT.mp4" 18 null; else
  # 23: nothing to see between it and the frames (VMAF 97), and it stays under the 100 MB GitHub takes.
  deliver "$OUT.mp4" 23 null
  deliver "$OUT-1080p.mp4" 20 scale=1920:1080:flags=lanczos+accurate_rnd
fi
