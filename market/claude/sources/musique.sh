#!/usr/bin/env bash
# The film's soundtrack: "Werq" cut to length on its bar lines (1.92 s each), and vity's
# own chime (src/lib/chime.ts) when the app calls (bar 10) and reminds (bar 42).
#   bash musique.sh Werq.mp3 musique.wav
set -e
cut() { awk -v a="$1" -v b="$2" 'BEGIN{printf "atrim=%.4f:%.4f,asetpts=PTS-STARTPTS",a*1.92+0.012,b*1.92+0.032}'; }
note() { echo "aevalsrc='0.18*sin(2*PI*$1*t)*min(t/0.04\,1)*exp(-4.6*max(t-0.04\,0))':d=1.7:s=48000"; }
J=acrossfade=d=0.02:c1=qsin:c2=qsin
ffmpeg -v error -y -i "$1" -filter_complex "
[0]asplit=4[a][b][c][d];
[a]$(cut 40 72)[a1];[b]$(cut 24 36)[b1];[c]$(cut 44 48)[c1];[d]$(cut 72 81.6)[d1];
[a1][b1]$J[x];[x][c1]$J[y];[y][d1]$J,aresample=48000[music];
$(note 659.25)[n1];$(note 987.77),adelay=320[n2];
[n1][n2]amix=2:normalize=0,aformat=channel_layouts=stereo,asplit[k1][k2];
[k1]adelay=19213:all=1,volume=0.9[c1x];[k2]adelay=80653:all=1,volume=1.1[c2x];
[music][c1x][c2x]amix=3:normalize=0:duration=first,volume=-1.5dB,alimiter=limit=0.84:level=0[o]" -map "[o]" "$2"
