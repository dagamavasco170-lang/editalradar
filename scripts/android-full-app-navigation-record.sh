#!/usr/bin/env bash
set -euo pipefail
: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE não está definido}"
: "${RUNNER_TEMP:?RUNNER_TEMP não está definido}"

APP_ID="br.com.editalradar.app"
REMOTE_VIDEO="/sdcard/editalradar-full-app-navigation.mp4"
OUTPUT_VIDEO="$GITHUB_WORKSPACE/android-full-app-navigation-recording.mp4"
CAPTURE_DIR="$GITHUB_WORKSPACE/android-full-app-navigation-frames"
TRANSITION_LOG="$GITHUB_WORKSPACE/android-full-app-navigation.log"
MANIFEST="$GITHUB_WORKSPACE/android-full-app-navigation-manifest.txt"
MAX_INTERACTIONS_PER_TAB="${MAX_INTERACTIONS_PER_TAB:-4}"
mkdir -p "$CAPTURE_DIR"
: >"$TRANSITION_LOG"
: >"$MANIFEST"
RECORDER_PID=""

finish_recording() {
  local exit_code=$?
  if [[ -n "${LOGCAT_PID:-}" ]]; then
    kill "$LOGCAT_PID" >/dev/null 2>&1 || true
    wait "$LOGCAT_PID" 2>/dev/null || true
  fi
  if [[ -n "$RECORDER_PID" ]]; then
    adb shell "pid=\$(pidof screenrecord 2>/dev/null || true); if [[ -n \"\$pid\" ]]; then kill -2 \$pid; fi" >/dev/null 2>&1 || true
    wait "$RECORDER_PID" || true
  fi
  adb shell dumpsys activity activities >"$CAPTURE_DIR/final-activity-state.txt" 2>&1 || true
  adb shell pidof "$APP_ID" >"$CAPTURE_DIR/final-app-pid.txt" 2>&1 || true
  adb pull "$REMOTE_VIDEO" "$OUTPUT_VIDEO" >/dev/null 2>&1 || true
  if [[ ! -s "$OUTPUT_VIDEO" ]]; then
    echo "::error::A gravação integral do aplicativo não foi gerada."
    return 1
  fi
  if ! command -v ffmpeg >/dev/null 2>&1; then
    echo "::error::ffmpeg é necessário para extrair todos os frames do vídeo."
    return 1
  fi
  mkdir -p "$CAPTURE_DIR/video-frames"
  # screenrecord pode produzir PTS duplicados; normaliza a linha temporal sem
  # descartar frames para garantir a extração integral, sem amostragem.
  ffmpeg -hide_banner -loglevel error -i "$OUTPUT_VIDEO" -map 0:v:0 \
    -vf "setpts=N/(30*TB),format=yuvj420p" -fps_mode passthrough -q:v 4 -start_number 1 \
    "$CAPTURE_DIR/video-frames/frame-%06d.jpg"
  local frame_count decoded_frame_count
  frame_count=$(find "$CAPTURE_DIR/video-frames" -maxdepth 1 -name 'frame-*.jpg' | wc -l)
  decoded_frame_count=$(ffprobe -v error -select_streams v:0 -count_frames \
    -show_entries stream=nb_read_frames -of default=noprint_wrappers=1:nokey=1 "$OUTPUT_VIDEO")
  if [[ "$frame_count" -ne "$decoded_frame_count" ]]; then
    echo "::error::Extração incompleta: extraídos=$frame_count decodificados=$decoded_frame_count"
    return 1
  fi
  {
    echo "video=$OUTPUT_VIDEO"
    echo "bytes=$(stat -c '%s' "$OUTPUT_VIDEO")"
    echo "frames_extracted=$frame_count"
    echo "frames_decoded=$decoded_frame_count"
    echo "frame_policy=every decoded video frame; no sampling"
    echo "captured_states=$(find "$CAPTURE_DIR" -maxdepth 1 -name '*.png' | wc -l)"
  } | tee -a "$MANIFEST"
  if [[ "$frame_count" -lt 1 ]]; then
    echo "::error::Nenhum frame foi extraído da gravação."
    return 1
  fi
  echo "Gravação integral salva; $frame_count frames extraídos."
  return "$exit_code"
}
trap finish_recording EXIT

capture_state() {
  local label="$1"
  local safe_name index remote_png remote_xml
  safe_name=$(printf '%s' "$label" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9-]/-/g; s/--*/-/g')
  index=$(printf '%03d' "$(find "$CAPTURE_DIR" -maxdepth 1 -name '*.png' | wc -l)")
  remote_png="/sdcard/editalradar-state.png"
  remote_xml="/sdcard/editalradar-state.xml"
  adb shell screencap -p "$remote_png" >/dev/null
  adb pull "$remote_png" "$CAPTURE_DIR/$index-$safe_name.png" >/dev/null
  adb shell uiautomator dump "$remote_xml" >/dev/null 2>&1
  adb shell cat "$remote_xml" >"$CAPTURE_DIR/$index-$safe_name.xml"
  echo "[$(date -u +%FT%TZ)] captured=$label" | tee -a "$TRANSITION_LOG"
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
candidates = []
for node in root.iter("node"):
    if node.attrib.get("text", "").strip() != wanted and node.attrib.get("content-desc", "").strip() != wanted:
        continue
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", node.attrib.get("bounds", ""))
    if match:
        left, top, right, bottom = map(int, match.groups())
        if right > left and bottom > top:
            candidates.append((bottom, (left + right) // 2, (top + bottom) // 2))
if not candidates:
    raise SystemExit(1)
# Labels duplicados podem existir em conteúdo rolável. A navegação inferior
# fica mais próxima da borda inferior, portanto priorizamos o maior bottom.
_, x, y = max(candidates)
print(x, y)
PY
}

list_safe_click_targets() {
  python3 - "$1" "$MAX_INTERACTIONS_PER_TAB" <<'PY'
import re
import sys
import xml.etree.ElementTree as ET
try:
    root = ET.parse(sys.argv[1]).getroot()
except (ET.ParseError, OSError):
    raise SystemExit(0)
limit = int(sys.argv[2])
# Whitelist: nunca tocar links externos, calendários, pagamentos, autenticação,
# downloads ou ações que possam tirar o app da atividade em primeiro plano.
safe = re.compile(r"(?i)^(ativar modo escuro|desativar modo escuro|ver notificações)$")
seen = set()
count = 0
for node in root.iter("node"):
    if node.attrib.get("clickable") != "true" and node.attrib.get("focusable") != "true":
        continue
    label = (node.attrib.get("content-desc") or node.attrib.get("text") or "").strip()
    bounds = node.attrib.get("bounds", "")
    match = re.fullmatch(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", bounds)
    if not match or not safe.fullmatch(label):
        continue
    left, top, right, bottom = map(int, match.groups())
    if right <= left or bottom <= top:
        continue
    center = ((left + right) // 2, (top + bottom) // 2)
    if center in seen:
        continue
    seen.add(center)
    print(f"{center[0]} {center[1]} {label[:90].replace(chr(9), ' ')}")
    count += 1
    if count >= limit:
        break
PY
}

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
adb logcat -c
adb logcat -v threadtime >"$GITHUB_WORKSPACE/android-full-app-logcat.txt" 2>&1 &
LOGCAT_PID=$!

echo "Iniciando captura contínua da navegação (limite de 180 segundos)..."
adb shell screenrecord --bit-rate 6000000 --time-limit 180 "$REMOTE_VIDEO" \
  >"$RUNNER_TEMP/android-full-app-screenrecord.log" 2>&1 &
RECORDER_PID=$!
sleep 3

TABS=("Início" "Concursos" "Estudos" "Favoritos" "Comparar")
for TAB in "${TABS[@]}"; do
  CURRENT_XML="$RUNNER_TEMP/editalradar-current.xml"
  CENTER=""
  for attempt in $(seq 1 12); do
    : "$attempt"
    adb shell uiautomator dump /sdcard/editalradar-current.xml >/dev/null 2>&1 || true
    adb shell cat /sdcard/editalradar-current.xml >"$CURRENT_XML" 2>/dev/null || true
    if CENTER=$(find_label_center "$CURRENT_XML" "$TAB"); then break; fi
    sleep 2
  done
  if [[ -z "$CENTER" ]]; then
    echo "::error::A aba '$TAB' não foi encontrada na árvore de acessibilidade."
    cat "$CURRENT_XML" 2>/dev/null || true
    exit 1
  fi

  read -r TAP_X TAP_Y <<<"$CENTER"
  echo "[$(date -u +%FT%TZ)] Abrindo aba $TAB em ($TAP_X,$TAP_Y)" | tee -a "$TRANSITION_LOG"
  adb shell input tap "$TAP_X" "$TAP_Y"
  sleep 4
  capture_state "aba-$TAB"

  # Exercita controles acessíveis não destrutivos. Cada ação é registrada,
  # filmada, capturada e revertida com Back antes do próximo controle.
  adb shell uiautomator dump /sdcard/editalradar-controls.xml >/dev/null 2>&1 || true
  adb shell cat /sdcard/editalradar-controls.xml >"$CURRENT_XML" 2>/dev/null || true
  mapfile -t TARGETS < <(list_safe_click_targets "$CURRENT_XML")
  ACTION_INDEX=0
  for TARGET in "${TARGETS[@]}"; do
    read -r ACTION_X ACTION_Y ACTION_LABEL <<<"$TARGET"
    ACTION_INDEX=$((ACTION_INDEX + 1))
    echo "[$(date -u +%FT%TZ)] action=$TAB/$ACTION_INDEX label=$ACTION_LABEL" | tee -a "$TRANSITION_LOG"
    adb shell input tap "$ACTION_X" "$ACTION_Y"
    sleep 2
    capture_state "acao-$TAB-$ACTION_INDEX"
    adb shell input keyevent KEYCODE_BACK
    sleep 2
    # Reestabelece a aba de origem caso a ação tenha aberto outra tela.
    adb shell uiautomator dump /sdcard/editalradar-return.xml >/dev/null 2>&1 || true
    adb shell cat /sdcard/editalradar-return.xml >"$CURRENT_XML" 2>/dev/null || true
    if ! find_label_center "$CURRENT_XML" "$TAB" >/dev/null; then
      if CENTER=$(find_label_center "$CURRENT_XML" "Início"); then
        read -r HOME_X HOME_Y <<<"$CENTER"
        adb shell input tap "$HOME_X" "$HOME_Y"
        sleep 2
      fi
      adb shell uiautomator dump /sdcard/editalradar-return.xml >/dev/null 2>&1 || true
      adb shell cat /sdcard/editalradar-return.xml >"$CURRENT_XML" 2>/dev/null || true
      if CENTER=$(find_label_center "$CURRENT_XML" "$TAB"); then
        read -r RESTORE_X RESTORE_Y <<<"$CENTER"
        adb shell input tap "$RESTORE_X" "$RESTORE_Y"
        sleep 3
      fi
    fi
  done

  # Captura estados inferiores da tela para auditar conteúdo além da primeira dobra.
  for SCROLL_INDEX in 1 2 3; do
    adb shell input swipe 540 1500 540 520 450
    sleep 2
    if ! adb shell pidof "$APP_ID" >/dev/null 2>&1; then
      echo "::error::O processo do EditalRadar encerrou durante a navegação da aba '$TAB'."
      exit 1
    fi
    capture_state "rolagem-$TAB-$SCROLL_INDEX"
  done
  adb shell input swipe 540 520 540 1500 350
  sleep 2
done

echo "[$(date -u +%FT%TZ)] Navegação das cinco abas concluída." | tee -a "$TRANSITION_LOG"
echo "A gravação contém a navegação, interações seguras e rolagens; o trap extrairá cada frame."
