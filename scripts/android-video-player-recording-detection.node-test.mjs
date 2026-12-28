import assert from "node:assert/strict";
import test from "node:test";

import {
  shouldRunAndroidVideoPlayerRecording,
} from "./android-video-player-recording-detection.mjs";

const PATHS = {
  lessonsScreen:
    "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyVideoLessonsScreen.kt",
  playerActivity:
    "android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
  playerRecordingTest:
    "android/app/src/androidTest/java/br/com/editalradar/app/study/NativeStudyVideoPlayerRecordingTest.kt",
  focusScreen:
    "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyFocusScreen.kt",
  focusState:
    "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyFocusTimerState.kt",
  focusScreenTest:
    "android/app/src/androidTest/java/br/com/editalradar/app/study/NativeStudyFocusScreenTest.kt",
  recordingScript: "scripts/android-video-player-record.sh",
};

const TEST_NAMES = {
  playerImplementation: "runs the player diagnostic for native player changes",
  playerConfiguration: "runs diagnostics for player configuration changes",
  unrelatedChanges: "skips diagnostics for unrelated native and web changes",
  pathValidation: "normalizes relative paths and rejects invalid path values",
};

test(TEST_NAMES.playerImplementation, () => {
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([PATHS.lessonsScreen]),
    true,
  );
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([PATHS.playerActivity]),
    true,
  );
});

test(TEST_NAMES.playerConfiguration, () => {
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([PATHS.playerRecordingTest]),
    true,
  );
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([
      "android/app/src/main/AndroidManifest.xml",
      "android/app/build.gradle",
    ]),
    true,
  );
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([PATHS.recordingScript]),
    true,
  );
});

test(TEST_NAMES.unrelatedChanges, () => {
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([
      "android/app/src/main/java/br/com/editalradar/app/MainActivity.kt",
      PATHS.focusScreen,
      PATHS.focusState,
      PATHS.focusScreenTest,
      "src/StudyArea.jsx",
      "src/StudyArea.test.jsx",
    ]),
    false,
  );
});

test(TEST_NAMES.pathValidation, () => {
  assert.equal(
    shouldRunAndroidVideoPlayerRecording(["./" + PATHS.playerActivity]),
    true,
  );
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([
      "../" + PATHS.playerActivity,
      "",
      null,
    ]),
    false,
  );
  assert.equal(
    shouldRunAndroidVideoPlayerRecording("android/app/build.gradle"),
    false,
  );
});
