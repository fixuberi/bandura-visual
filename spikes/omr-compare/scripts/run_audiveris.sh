#!/usr/bin/env bash
# Audiveris 5.11.0 (admin-extracted MSI, bundled Zulu JRE 25) in batch mode, one fresh JVM per page.
# APPDATA/LOCALAPPDATA are redirected into tools/ so nothing is written to the user profile.
# Usage: [AUD_OUT=out/audiveris-sw AUD_SWITCHES="-constant ..."] bash scripts/run_audiveris.sh [pages...]   (from spikes/omr-compare)
set -u
cd "$(dirname "$0")/.."
A=tools/audiveris-5.11.0/Audiveris/Audiveris.exe
export APPDATA="$(cygpath -w "$PWD/tools/appdata")" LOCALAPPDATA="$(cygpath -w "$PWD/tools/localappdata")"
OUT=${AUD_OUT:-out/audiveris}
mkdir -p "$OUT"
PAGES="${*:-1 2 3 4 5 6 7}"
for p in $PAGES; do
  rm -rf "$OUT/p$p"
  t0=$(date +%s.%N)
  "$A" -batch -transcribe -export -output "$(cygpath -w "$PWD/$OUT/p$p")" \
    -constant org.audiveris.omr.sheet.BookManager.useCompression=false \
    -constant org.audiveris.omr.text.Language.defaultSpecification=ukr+eng \
    ${AUD_SWITCHES:-} \
    -- "$(cygpath -w "$PWD/inputs/masked/p$p.png")" > "$OUT/p$p.log" 2>&1
  rc=$?
  t1=$(date +%s.%N)
  wall=$(awk "BEGIN{printf \"%.1f\", $t1-$t0}")
  # MusicXML lands in $OUT/p$p/p$p/p$p.xml (or .mvtN.xml if Audiveris splits movements)
  xml=$(find "$OUT/p$p" -name "*.xml" ! -name "*.mvt*" | head -1)
  [ -z "$xml" ] && xml=$(find "$OUT/p$p" -name "*.mvt1.xml" | head -1)
  [ -n "$xml" ] && cp "$xml" "$OUT/p$p.musicxml"
  echo "{\"page\": $p, \"ok\": $([ $rc -eq 0 ] && [ -n "$xml" ] && echo true || echo false), \"exit\": $rc, \"wall_s\": $wall, \"xml\": \"${xml}\", \"device\": \"CPU (JVM, Zulu 25.0.3)\"}" > "$OUT/p$p.timing.json"
  cat "$OUT/p$p.timing.json"
done
