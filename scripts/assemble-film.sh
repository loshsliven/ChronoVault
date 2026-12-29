#!/usr/bin/env bash
# Automated ChronoVault 1-Minute (4 x 15s) Narrated Launch Film assembler (ffmpeg).
#
# Usage:
#   bash scripts/assemble-film.sh assemble
#
# Inputs (marketing/video/):
#   v2_clip1_link.mp4       (15s, 16:9, Omni 1.2 Flash with synced VO)
#   v2_clip2_dupes.mp4      (15s, 16:9, Omni 1.2 Flash with synced VO)
#   v2_clip3_search.mp4     (15s, 16:9, Omni 1.2 Flash with synced VO)
#   v2_clip4_portable.mp4   (15s, 16:9, Omni 1.2 Flash with synced VO)
#
# Output:
#   marketing/video/chronovault_film_60s.mp4  (1920x1080, 24fps, H.264, AAC 48kHz)
#   marketing/poster.jpg                      (1920x1080 poster frame)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VDIR="$ROOT/marketing/video"
C1="$VDIR/v2_clip1_link.mp4"
C2="$VDIR/v2_clip2_dupes.mp4"
C3="$VDIR/v2_clip3_search.mp4"
C4="$VDIR/v2_clip4_portable.mp4"
ICON="$ROOT/apps/desktop/src-tauri/icons/128x128@2x.png"
OUT="$VDIR/chronovault_film_60s.mp4"
POSTER="$ROOT/marketing/poster.jpg"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

for f in "$C1" "$C2" "$C3" "$C4"; do
  [[ -f "$f" ]] || { echo "ERROR: Missing $f" >&2; exit 1; }
done

echo "==> 1/3 Normalizing 4 x 15s clips (1920x1080, 24fps, unified grade, normalized VO loudness)..."
GRADE="scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,fps=24,eq=contrast=1.03:saturation=1.03,format=yuv420p"
AFILT="loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000"
for i in 1 2 3 4; do
  eval "IN=\$C$i"
  ffmpeg -y -i "$IN" -vf "$GRADE" -af "$AFILT" -c:v libx264 -crf 16 -preset medium -c:a aac -b:a 192k -ar 48000 "$TMP/c${i}.mp4" >/dev/null 2>&1
done

echo "==> 2/3 Stitching 4 clips with crisp 0.35s section transitions..."
ffmpeg -y -i "$TMP/c1.mp4" -i "$TMP/c2.mp4" -i "$TMP/c3.mp4" -i "$TMP/c4.mp4" \
  -filter_complex "\
    [0:v][1:v]xfade=transition=fade:duration=0.35:offset=14.65[v01]; \
    [v01][2:v]xfade=transition=fade:duration=0.35:offset=29.30[v02]; \
    [v02][3:v]xfade=transition=fade:duration=0.35:offset=43.95[vout]; \
    [0:a][1:a]acrossfade=d=0.35[a01]; \
    [a01][2:a]acrossfade=d=0.35[a02]; \
    [a02][3:a]acrossfade=d=0.35[aout]" \
  -map "[vout]" -map "[aout]" -c:v libx264 -crf 16 -preset medium -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 "$TMP/stitched.mp4" >/dev/null 2>&1

echo "==> 3/3 Adding ChronoVault end-card + returning cleanly to first frame (no black screen)..."
ENDCARD="$TMP/endcard.png"
convert -size 1920x1080 xc:"rgba(9,10,13,0.86)" \
  \( "$ICON" -resize 156x156 \) -gravity center -geometry +0-110 -composite \
  -fill "#f3f4f6" -font DejaVu-Sans-Bold -pointsize 76 -gravity center -annotate +0+45 "ChronoVault" \
  -fill "#fb7185" -font DejaVu-Sans -pointsize 32 -gravity center -annotate +0+115 "Index · Tag · Browse · Export · Free for Windows" \
  "$ENDCARD"

# Extract the crisp opening monitor frame (at 1.0s of Clip 1) so the video ends cleanly on it
FIRSTFRAME="$TMP/first_frame.png"
ffmpeg -y -ss 1.0 -i "$TMP/c1.mp4" -frames:v 1 -q:v 1 "$FIRSTFRAME" >/dev/null 2>&1

DUR=$(ffprobe -v error -show_entries format=duration -of default=nw=1:nk=1 "$TMP/stitched.mp4" | awk '{printf "%.2f", $1}')
EC_START=$(awk -v d="$DUR" 'BEGIN{printf "%.2f", (d>4 ? d-3.8 : 0)}')
FF_START=$(awk -v d="$DUR" 'BEGIN{printf "%.2f", (d>1.5 ? d-1.0 : 0)}')
A_FADE=$(awk -v d="$DUR" 'BEGIN{printf "%.2f", (d>1 ? d-0.7 : 0)}')

ffmpeg -y -i "$TMP/stitched.mp4" -loop 1 -t "$DUR" -i "$ENDCARD" -loop 1 -t "$DUR" -i "$FIRSTFRAME" \
  -filter_complex "\
    [1:v]format=rgba,fade=t=in:st=${EC_START}:d=0.45:alpha=1[ec]; \
    [2:v]format=rgba,fade=t=in:st=${FF_START}:d=0.45:alpha=1[ff]; \
    [0:v][ec]overlay=0:0:shortest=1[v1]; \
    [v1][ff]overlay=0:0:shortest=1[vout]; \
    [0:a]afade=t=in:st=0:d=0.3,afade=t=out:st=${A_FADE}:d=0.5[aout]" \
  -map "[vout]" -map "[aout]" -c:v libx264 -crf 17 -preset medium -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -movflags +faststart -shortest "$OUT" >/dev/null 2>&1

ffmpeg -y -ss 18 -i "$OUT" -frames:v 1 -q:v 2 "$POSTER" >/dev/null 2>&1
echo "[OK] Master 1-min film -> $OUT ($(du -h "$OUT" | awk '{print $1}'), ${DUR}s)"
echo "[OK] Poster            -> $POSTER"
