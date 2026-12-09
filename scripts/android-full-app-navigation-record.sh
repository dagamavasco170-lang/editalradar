#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE não está definido}"
: "${RUNNER_TEMP:?RUNNER_TEMP não está definido}"
APP_ID="br.com.editalradar.app"
REMOTE_VIDEO="/sdcard/editalradar-full-app-navigation.mp4"
OUTPUT_VIDEO="$GITHUB_WORKSPACE/android-full-app-navigation-recording.mp4"
CAPTURE_DIR="$GITHUB_WORKSPACE/android-full-app-navigation-frames"
TRANSITION_LOG="$GITHUB_WORKSPACE/android-full-app-navigation.log"
mkdir -p "$CAPTURE_DIR"
: >"$TRANSITION_LOG"
RECORDER_PID=""
finish_recording() {
  local exit_code=$?
  if [[ -n "$RECORDER_PID" ]]; then
    adb shell "pid=\$(pidof screenrecord 2>/dev/null || true); if [[ -n \"\$pid\" ]]; then kill -2 \$pid; fi" >/dev/null 2>&1 || true
    wait "$RECORDER_PID" || true
  fi
  adb pull "$REMOTE_VIDEO" "$OUTPUT_VIDEO" >/dev/null 2>&1 || true
  if [[ -s "$OUTPUT_VIDEO" ]]; then
    echo "Gravação completa: $OUTPUT_VIDEO ($(stat -c '%s' "$OUTPUT_VIDEO") bytes)"
  else
    echo "::error::A gravação completa do aplicativo não foi gerada."
    return 1
  fi
  return "$exit_code"
}
trap finish_recording EXIT
adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell rm -f "$REMOTE_VIDEO" >/dev/null 2>&1 || true
adb shell am force-stop "$APP_ID"
adb shell am start -W -n "$APP_ID/.MainActivity"
for attempt in $(seq 1 30); do
  if adb shell pidof "$APP_ID" >/dev/null 2>&1; then break; fi
  sleep 2
done
adb shell pidof "$APP_ID" >/dev/null
echo "Iniciando gravação integral da navegação Android..."
adb shell screenrecord --bit-rate 6000000 --time-limit 120 "$REMOTE_VIDEO" \
  >"$RUNNER_TEMP/android-full-app-screenrecord.log" 2>&1 &
RECORDER_PID=$!
sleep 2
capture_window() {
  local destination="$1"
  local remote="/sdcard/editalradar-current-window.xml"
  adb shell rm -f "$remote" >/dev/null 2>&1 || true
  adb shell uiautomator dump "$remote" >/dev/null 2>&1
  adb shell cat "$remote" >"$RUNNER_TEMP/editalradar-current-window.xml"
  cp "$RUNNER_TEMP/editalradar-current-window.xml" "$destination.xml"
}
find_label_center() {
  python3 - "$1" "$2" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
except (ET.ParseError, OSError):
    raise SystemExit(1)
wanted = sys.argv[2]
for node in root.iter("node"):
    if node.attrib.get("text", "").strip() != wanted and node.attrib.get("content-desc", "").strip() != wanted:
        continue
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    if match is None:
        continue
    left, top, right, bottom = map(int, match.groups())
    print((left + right) // 2, (top + bottom) // 2)
    raise SystemExit(0)
raise SystemExit(1)
PY
}
TABS=("Início" "Concursos" "Estudos" "Favoritos" "Comparar")
INDEX=0
for TAB in "${TABS[@]}"; do
  WINDOW_XML="$RUNNER_TEMP/editalradar-tab-$INDEX"
  LABEL_FOUND=false
  for attempt in $(seq 1 12); do
    : "$attempt"
    if capture_window "$WINDOW_XML" && CENTER="$(find_label_center "$WINDOW_XML.xml" "$TAB")"; then
      LABEL_FOUND=true
      break
    fi
    sleep 2
  done
  if [[ "$LABEL_FOUND" != "true" ]]; then
    echo "::error::A aba '$TAB' não foi encontrada na árvore de acessibilidade."
    cat "$WINDOW_XML.xml" 2>/dev/null || true
    exit 1
  fi
  read -r TAP_X TAP_Y <<<"$CENTER"
  echo "[$(date -u +%FT%TZ)] Abrindo aba $TAB em ($TAP_X,$TAP_Y)" | tee -a "$TRANSITION_LOG"
  adb shell input tap "$TAP_X" "$TAP_Y"
  sleep 6
  SAFE_NAME="$(printf '%s' "$TAB" | tr '[:upper:]' '[:lower:]' | tr ' ' '-')"
  adb shell screencap -p "/sdcard/editalradar-$SAFE_NAME.png" >/dev/null
  adb pull "/sdcard/editalradar-$SAFE_NAME.png" "$CAPTURE_DIR/$(printf '%02d' "$INDEX")-$SAFE_NAME.png" >/dev/null
  capture_window "$CAPTURE_DIR/$(printf '%02d' "$INDEX")-$SAFE_NAME"
  echo "captured=$TAB" >>"$TRANSITION_LOG"
  INDEX=$((INDEX + 1))
done
WINDOW_XML="$RUNNER_TEMP/editalradar-return-home"
capture_window "$WINDOW_XML"
if CENTER="$(find_label_center "$WINDOW_XML.xml" "Início")"; then
  read -r TAP_X TAP_Y <<<"$CENTER"
  adb shell input tap "$TAP_X" "$TAP_Y"
  sleep 5
  adb shell screencap -p /sdcard/editalradar-home-return.png >/dev/null
  adb pull /sdcard/editalradar-home-return.png "$CAPTURE_DIR/06-home-return.png" >/dev/null
  capture_window "$CAPTURE_DIR/06-home-return"
  echo "captured=retorno-Início" >>"$TRANSITION_LOG"
else
  echo "::error::Não foi possível validar o retorno à aba Início."
  exit 1
fi
echo "Navegação gravada: ${#TABS[@]} abas + retorno ao início."
