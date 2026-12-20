#!/usr/bin/env bash
# Builds the 15 s opening shot of the pitch video (0:00-0:15) from free Pexels stock footage, with music,
# and a 3:00 music bed for the whole video.
# Output (git-ignored): media/opening.mp4, media/music-bed.m4a. Needs curl, ffmpeg and the DejaVu fonts.
#
# Clips (Pexels license: free to use and modify, no attribution required):
#   https://www.pexels.com/video/9790139/  plug going into a white car
#   https://www.pexels.com/video/9790138/  connector close-up with charger LEDs
#   https://www.pexels.com/video/9790134/  car charging at a kerbside charger
#
# Music (Creative Commons, free with credit; the credit is in docs/pitch-video.md and must appear in the video
# description or end card):
#   "Inspired" Kevin MacLeod (incompetech.com)
#   Licensed under Creative Commons: By Attribution 4.0 License, http://creativecommons.org/licenses/by/4.0/
set -euo pipefail

cd "$(dirname "$0")/../.."
out=media
src=$out/stock
mkdir -p "$src"

for id in 9790139 9790138 9790134; do
  [ -s "$src/$id.mp4" ] || curl -fsSL -A 'Mozilla/5.0' -o "$src/$id.mp4" "https://www.pexels.com/download/video/$id/"
done
music=$out/music/Inspired.mp3
mkdir -p "$out/music"
[ -s "$music" ] || curl -fsSL -A 'Mozilla/5.0' -o "$music" \
  'https://incompetech.com/music/royalty-free/mp3-royaltyfree/Inspired.mp3'

bold=/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf
book=/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf
norm='scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=30,format=yuv420p,setsar=1'

# 4.5 s + 5 s + 6.5 s with two 0.5 s crossfades = 15 s. The title fades in over the last shot.
ffmpeg -v error -y \
  -ss 1 -t 4.5 -i "$src/9790139.mp4" \
  -ss 2 -t 5 -i "$src/9790138.mp4" \
  -ss 2 -t 6.5 -i "$src/9790134.mp4" \
  -t 15 -i "$music" \
  -filter_complex "
    [0:v]$norm[a];[1:v]$norm[b];[2:v]$norm[c];
    [a][b]xfade=transition=fade:duration=0.5:offset=4[ab];
    [ab][c]xfade=transition=fade:duration=0.5:offset=8.5,
    drawbox=x=0:y=ih*0.62:w=iw:h=ih*0.26:color=black@0.55:t=fill:enable='gte(t,10)',
    drawtext=fontfile=$bold:text='EgePay':fontsize=96:fontcolor=white:x=120:y=h*0.645:alpha='min(1,max(0,(t-10)/0.6))',
    drawtext=fontfile=$book:text='Confidential EV charging payments on BNB Chain':fontsize=48:fontcolor=0xF0B90B:x=124:y=h*0.645+112:alpha='min(1,max(0,(t-10.3)/0.6))',
    fade=t=in:st=0:d=0.5,fade=t=out:st=14.5:d=0.5,format=yuv420p[v];
    [3:a]loudnorm=I=-18:TP=-1.5:LRA=11,afade=t=in:st=0:d=1,afade=t=out:st=13:d=2,aresample=48000[a]" \
  -map '[v]' -map '[a]' -c:v libx264 -preset slow -crf 18 -pix_fmt yuv420p -profile:v high -level 4.1 \
  -c:a aac -b:a 192k -movflags +faststart "$out/opening.mp4"

# Bed for the full 3:00 cut, quieter so the narration stays on top (voice around -16 LUFS).
ffmpeg -v error -y -t 180 -i "$music" \
  -af 'loudnorm=I=-28:TP=-3:LRA=11,afade=t=in:st=0:d=1,afade=t=out:st=175:d=5,aresample=48000' \
  -c:a aac -b:a 192k "$out/music-bed.m4a"

echo "wrote $out/opening.mp4 and $out/music-bed.m4a"
