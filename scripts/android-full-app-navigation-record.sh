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
mkdir -p "$CAPTURE_DIR"
: >"$TRANSITION_LOG"
: >"$MANIFEST"
RECORDER_PID=""

wait_for_adb_device() {
  local attempt state
  # Each recovery attempt has a hard budget. A disconnected emulator must not
  # hold a single screenshot for several minutes or consume the whole job.
  for attempt in $(seq 1 2); do
    state="$(timeout 3 adb get-state 2>/dev/null || true)"
    if [[ "$state" == "device" ]]; then
      return 0
    fi
    timeout 2 adb start-server >/dev/null 2>&1 || true
    timeout 3 adb wait-for-device >/dev/null 2>&1 || true
    sleep 1
  done
  echo "::warning::ADB não estabilizou após 2 tentativas com orçamento máximo de 18 segundos."
  adb devices -l || true
  return 1
}

finish_recording() {
  local exit_code=$?
  if [[ -n "${LOGCAT_PID:-}" ]]; then
    kill "$LOGCAT_PID" >/dev/null 2>&1 || true
    wait "$LOGCAT_PID" 2>/dev/null || true
  fi
  if [[ -n "$RECORDER_PID" ]]; then
    # O screenrecord precisa receber SIGINT no dispositivo para finalizar o
    # contêiner MP4; aguarda-se o encerramento antes de transferir o arquivo.
    if wait_for_adb_device; then
      # The variables and commands must expand on the Android shell, not this runner.
      # shellcheck disable=SC2016
      adb shell 'pid="$(pidof screenrecord 2>/dev/null || true)"; if [ -n "$pid" ]; then kill -2 "$pid"; fi' >/dev/null 2>&1 || true
    fi
    wait "$RECORDER_PID" || true
  fi
  wait_for_adb_device || true
  adb shell dumpsys activity activities >"$CAPTURE_DIR/final-activity-state.txt" 2>&1 || true
  adb shell pidof "$APP_ID" >"$CAPTURE_DIR/final-app-pid.txt" 2>&1 || true
  local pull_attempt
  for pull_attempt in $(seq 1 3); do
    if wait_for_adb_device && adb pull "$REMOTE_VIDEO" "$OUTPUT_VIDEO" >/dev/null 2>&1 && [[ -s "$OUTPUT_VIDEO" ]]; then
      break
    fi
    echo "Tentativa $pull_attempt/3 de recuperar a gravação MP4 falhou; reconectando ADB..."
    sleep 2
  done
  if [[ ! -s "$OUTPUT_VIDEO" ]]; then
    echo "::error::A gravação integral do aplicativo não foi recuperada após 5 tentativas."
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
    -vf "setpts=N/(30*TB)" -fps_mode passthrough -c:v png -pix_fmt rgb24 \
    -compression_level 1 -start_number 1 \
    "$CAPTURE_DIR/video-frames/frame-%06d.png"
  local frame_count decoded_frame_count
  frame_count=$(find "$CAPTURE_DIR/video-frames" -maxdepth 1 -name 'frame-*.png' | wc -l)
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
  local safe_name index remote_xml xml_tmp png_tmp attempt
  safe_name=$(printf '%s' "$label" | tr '[:upper:]' '[:lower:]' | sed 's/[^a-z0-9-]/-/g; s/--*/-/g')
  index=$(printf '%03d' "$(find "$CAPTURE_DIR" -maxdepth 1 -name '*.png' | wc -l)")
  remote_xml="/sdcard/editalradar-state.xml"
  xml_tmp="$CAPTURE_DIR/$index-$safe_name.xml.tmp"
  png_tmp="$CAPTURE_DIR/$index-$safe_name.png.tmp"

  # ADB pode alternar brevemente para offline durante capturas pesadas no
  # Android 15. Repete dump e leitura antes de abortar toda a navegação.
  for attempt in $(seq 1 2); do
    if wait_for_adb_device &&
      timeout 3 adb shell rm -f "$remote_xml" >/dev/null 2>&1 &&
      timeout 10 adb shell uiautomator dump "$remote_xml" >/dev/null 2>&1 &&
      timeout 4 adb shell cat "$remote_xml" >"$xml_tmp" 2>/dev/null &&
      grep -q '<hierarchy' "$xml_tmp"; then
      mv "$xml_tmp" "$CAPTURE_DIR/$index-$safe_name.xml"
      break
    fi
    echo "Captura XML $label: tentativa $attempt/2 falhou." | tee -a "$TRANSITION_LOG"
    sleep 2
  done
  if [[ ! -s "$CAPTURE_DIR/$index-$safe_name.xml" ]]; then
    echo "::error::Não foi possível obter a árvore XML do estado $label."
    return 1
  fi

  sleep 1
  # Usa exec-out para transmitir PNG diretamente ao runner, evitando uma
  # segunda operação pull no mesmo arquivo remoto após cada UIAutomator dump.
  for attempt in $(seq 1 2); do
    if wait_for_adb_device &&
      timeout 10 adb exec-out screencap -p >"$png_tmp" 2>/dev/null &&
      [[ -s "$png_tmp" ]] &&
      file "$png_tmp" | grep -q 'PNG image data'; then
      mv "$png_tmp" "$CAPTURE_DIR/$index-$safe_name.png"
      break
    fi
    rm -f "$png_tmp"
    echo "Captura PNG $label: tentativa $attempt/2 falhou." | tee -a "$TRANSITION_LOG"
    sleep 2
  done
  if [[ ! -s "$CAPTURE_DIR/$index-$safe_name.png" ]]; then
    echo "::error::Não foi possível salvar o screenshot do estado $label."
    return 1
  fi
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

is_app_foreground() {
  local resumed
  resumed=$(adb shell dumpsys activity activities 2>/dev/null | grep -E 'mResumedActivity|topResumedActivity' | head -n 1 || true)
  [[ "$resumed" == *"$APP_ID"* ]]
}

assert_app_foreground() {
  if ! is_app_foreground; then
    echo "::error::O EditalRadar deixou de estar em primeiro plano durante $1."
    adb shell dumpsys activity activities | tail -n 80 || true
    exit 1
  fi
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
  assert_app_foreground "abertura da aba $TAB"
  capture_state "aba-$TAB"

  # Captura estados inferiores da tela para auditar conteúdo além da primeira dobra.
  for SCROLL_INDEX in 1 2 3; do
    adb shell input swipe 540 1500 540 520 450
    sleep 2
    assert_app_foreground "rolagem da aba $TAB"
    capture_state "rolagem-$TAB-$SCROLL_INDEX"
  done
  adb shell input swipe 540 520 540 1500 350
  sleep 2
done

echo "[$(date -u +%FT%TZ)] Navegação das cinco abas concluída." | tee -a "$TRANSITION_LOG"
echo "A gravação contém navegação e rolagens nas cinco abas; ações em controles serão validadas em testes instrumentados separados."
