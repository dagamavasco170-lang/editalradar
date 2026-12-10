#!/usr/bin/env bash
set -uo pipefail

: "${GITHUB_WORKSPACE:?GITHUB_WORKSPACE não está definido pelo GitHub Actions}"
: "${RUNNER_TEMP:?RUNNER_TEMP não está definido pelo GitHub Actions}"

REMOTE_VIDEO="/sdcard/editalradar-video-player.mp4"
OUTPUT_VIDEO="$GITHUB_WORKSPACE/android-video-player-recording.mp4"
TEST_LOG="$GITHUB_WORKSPACE/android-video-player-recording-test.log"
LOGCAT_OUTPUT="$GITHUB_WORKSPACE/android-video-player-logcat.txt"
SCREEN_OUTPUT="$GITHUB_WORKSPACE/android-video-player-final-screen.png"
AFTER_TAP_SCREEN_OUTPUT="$GITHUB_WORKSPACE/android-video-player-after-tap.png"
INTERACTION_LOG="$GITHUB_WORKSPACE/android-video-player-interaction.log"
: >"$INTERACTION_LOG"
RECORDER_PID=""
TEST_PID=""
SCREEN_CAPTURED=0
TEST_EXIT=0
PLAYER_READY=0
PLAYER_TAP_SENT=0
APP_ACTIVITY_SEEN=0

finish_recording() {
  local exit_code=$?
  echo "Finalizando gravação de tela do player (test exit: $TEST_EXIT, script exit: $exit_code)..."

  if [[ -n "$RECORDER_PID" ]]; then
    # shellcheck disable=SC2016 # Expand variables inside the remote Android shell, not on the runner.
    adb shell 'pid="$(pidof screenrecord 2>/dev/null || true)"; if [[ -n "$pid" ]]; then kill -2 $pid; fi' \
      >/dev/null 2>&1 || true
    wait "$RECORDER_PID" || true
  fi

  adb pull "$REMOTE_VIDEO" "$OUTPUT_VIDEO" >/dev/null 2>&1 || true
  adb logcat -d -v time >"$LOGCAT_OUTPUT" 2>&1 || true
  if [[ "$SCREEN_CAPTURED" -ne 1 ]]; then
    adb shell screencap -p /sdcard/editalradar-video-player-final.png >/dev/null 2>&1 || true
    adb pull /sdcard/editalradar-video-player-final.png "$SCREEN_OUTPUT" >/dev/null 2>&1 || true
  fi

  if [[ -s "$OUTPUT_VIDEO" ]]; then
    echo "Gravação MP4 preservada: $OUTPUT_VIDEO ($(stat -c '%s' "$OUTPUT_VIDEO") bytes)"
  else
    echo "::warning::O emulador não produziu o MP4 esperado."
  fi
}
trap finish_recording EXIT

adb shell input keyevent KEYCODE_WAKEUP >/dev/null 2>&1 || true
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
adb shell rm -f "$REMOTE_VIDEO" >/dev/null 2>&1 || true
echo "Preparando o APK instrumentado antes de iniciar a gravação..."
(
  cd "$GITHUB_WORKSPACE/android" &&
    gradle assembleDebugAndroidTest --no-daemon --max-workers=2
)

adb logcat -c

echo "Iniciando screenrecord no emulador Android..."
adb shell screenrecord --bit-rate 4000000 --time-limit 90 "$REMOTE_VIDEO" \
  >"$RUNNER_TEMP/android-video-screenrecord.log" 2>&1 &
RECORDER_PID=$!
sleep 2

echo "Abrindo a tela nativa de videoaulas para diagnóstico visual; isto não comprova reprodução..."
set +e
(
  cd "$GITHUB_WORKSPACE/android" &&
    gradle connectedDebugAndroidTest --no-daemon --max-workers=2 \
      "-Pandroid.testInstrumentationRunnerArguments.class=br.com.editalradar.app.study.NativeStudyVideoPlayerRecordingTest#capturesSelectedVideoLessonPlayerForDiagnostics"
) 2>&1 | tee "$TEST_LOG" &
TEST_PID=$!

# Capture while the app's Activity is still resumed; the EXIT trap runs after
# Android instrumentation tears it down and would otherwise save the launcher.
for _ in {1..70}; do
  if ! kill -0 "$TEST_PID" >/dev/null 2>&1; then
    break
  fi
  ACTIVE_ACTIVITY="$(adb shell dumpsys activity activities 2>/dev/null | grep -E 'mResumedActivity|topResumedActivity' | tail -n 1 || true)"
  if [[ "$ACTIVE_ACTIVITY" == *"br.com.editalradar.app/"* && "$ACTIVE_ACTIVITY" != *"br.com.editalradar.app.test/"* ]]; then
    APP_ACTIVITY_SEEN=1
    echo "Aguardando o carregamento do player incorporado antes de interagir..."
    for _ in {1..30}; do
      if adb logcat -d -v brief | grep -Fq "YouTube embed page finished: video="; then
        PLAYER_READY=1
        break
      fi
      if adb logcat -d -v brief | grep -Fq "Resource load failed:"; then
        break
      fi
      sleep 1
    done
    if [[ "$PLAYER_READY" -eq 1 ]]; then
      echo "Player incorporado carregado; captura e toque serão executados no player."
    else
      echo "::error::A aula selecionada não carregou o embed do YouTube em 30 segundos."
      echo "player_ready=0 activity=$ACTIVE_ACTIVITY" >>"$INTERACTION_LOG"
      adb shell uiautomator dump /sdcard/editalradar-video-player-final.xml >/dev/null 2>&1 || true
      adb pull /sdcard/editalradar-video-player-final.xml "$GITHUB_WORKSPACE/android-video-player-final.xml" >/dev/null 2>&1 || true
      adb shell screencap -p /sdcard/editalradar-video-player-final.png >/dev/null 2>&1 || true
      adb pull /sdcard/editalradar-video-player-final.png "$SCREEN_OUTPUT" >/dev/null 2>&1 || true
      SCREEN_CAPTURED=1
      exit 1
    fi
    echo "Capturando screenshot durante a tela nativa de videoaulas: $ACTIVE_ACTIVITY"
    if adb shell screencap -p /sdcard/editalradar-video-player-final.png >/dev/null 2>&1 &&
      adb pull /sdcard/editalradar-video-player-final.png "$SCREEN_OUTPUT" >/dev/null 2>&1 &&
      [[ -s "$SCREEN_OUTPUT" ]]; then
      SCREEN_CAPTURED=1
      echo "Screenshot de diagnóstico capturado antes do encerramento do teste."
      DEVICE_SIZE="$(adb shell wm size 2>/dev/null | grep -oE '[0-9]+x[0-9]+' | tail -n 1 || true)"
      DEVICE_WIDTH="${DEVICE_SIZE%x*}"
      DEVICE_HEIGHT="${DEVICE_SIZE#*x}"
      if [[ "$DEVICE_WIDTH" =~ ^[0-9]+$ && "$DEVICE_HEIGHT" =~ ^[0-9]+$ ]]; then
        # The video surface follows the lesson header and progress summary.
        # On the Pixel 2 / 1080x1920 CI viewport its center is at ~31% of screen height.
        # Tap the actual center of the YouTube play overlay, not the upper edge of the iframe.
        TAP_X=$((DEVICE_WIDTH / 2))
        TAP_Y=$((DEVICE_HEIGHT * 31 / 100))
        echo "Enviando toque no botão Reproduzir vídeo em ($TAP_X,$TAP_Y; tela $DEVICE_SIZE)..."
        adb shell input tap "$TAP_X" "$TAP_Y" >/dev/null 2>&1 || true
        PLAYER_TAP_SENT=1
        printf 'tap=%s,%s screen=%s ready=%s\n' "$TAP_X" "$TAP_Y" "$DEVICE_SIZE" "$PLAYER_READY" >>"$INTERACTION_LOG"
      else
        echo "::warning::Não foi possível determinar a resolução do emulador; toque não executado."
      fi
      sleep 10
      echo "Toque de reprodução enviado ao player carregado; salvando evidências visuais."
      adb logcat -d -v brief | grep -E "YouTube embed page finished|Resource load failed|Resource HTTP error|JavaScript console|YouTube entered fullscreen|YouTube exited fullscreen" | tail -40 >>"$INTERACTION_LOG" || true
      echo "result=EMBED_PAGE_LOADED_PLAY_TAP_SENT" >>"$INTERACTION_LOG"
      if adb shell screencap -p /sdcard/editalradar-video-player-after-tap.png >/dev/null 2>&1 &&
        adb pull /sdcard/editalradar-video-player-after-tap.png "$AFTER_TAP_SCREEN_OUTPUT" >/dev/null 2>&1 &&
        [[ -s "$AFTER_TAP_SCREEN_OUTPUT" ]]; then
        echo "Screenshot após toque no player capturado."
      else
        echo "::error::Não foi possível capturar a tela após o toque de reprodução."
        exit 1
      fi
    fi
    break
  fi
  sleep 1
done

wait "$TEST_PID"
TEST_EXIT=$?
set -e

if [[ "$APP_ACTIVITY_SEEN" -ne 1 ]]; then
  echo "::error::A Activity do EditalRadar não foi confirmada em primeiro plano durante o teste do player."
  exit 1
fi

if [[ "$PLAYER_READY" -ne 1 || "$PLAYER_TAP_SENT" -ne 1 ]]; then
  echo "::error::O teste não comprovou embed carregado e toque de reprodução enviado ao player."
  exit 1
fi

if [[ "$TEST_EXIT" -ne 0 ]]; then
  echo "::error::O teste instrumentado de gravação do player falhou (exit $TEST_EXIT)."
  exit "$TEST_EXIT"
fi

echo "Embed carregado e interação de reprodução capturada. A confirmação de vídeo em movimento e fullscreen depende da revisão dos frames e dos eventos do WebChromeClient."
