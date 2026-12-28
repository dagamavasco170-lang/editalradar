import assert from "node:assert/strict";
import test from "node:test";

import {
  shouldRunAndroidVideoPlayerRecording,
} from "./android-video-player-recording-detection.mjs";

const STUDY_SOURCE = [
  "android/app/src/main/java",
  "br/com/editalradar/app/study",
];
const ANDROID_TEST_SOURCE = [
  "android/app/src/androidTest/java",
  "br/com/editalradar/app/study",
];
const MAIN_ACTIVITY = [
  "android/app/src/main/java",
  "br/com/editalradar/app",
  "MainActivity.kt",
].join("/");
const PLAYER_RECORDER_SCRIPT = [
  "scripts",
  "android-video-player-record.sh",
].join("/");
const PLAYER_RECORDER_SCRIPT = [
  "scripts",
  "android-video-player-record.sh",
].join("/");

const PATHS = {
  lessonsScreen: [
    ...STUDY_SOURCE,
    "NativeStudyVideoLessonsScreen.kt",
  ].join("/"),
  playerActivity: [
    ...STUDY_SOURCE,
    "NativeYouTubePlayerActivity.kt",
  ].join("/"),
  playerRecordingTest: [
    ...ANDROID_TEST_SOURCE,
    "NativeStudyVideoPlayerRecordingTest.kt",
  ].join("/"),
  focusScreen: [
    ...STUDY_SOURCE,
    "NativeStudyFocusScreen.kt",
  ].join("/"),
  focusState: [
    ...STUDY_SOURCE,
    "NativeStudyFocusTimerState.kt",
  ].join("/"),
  focusScreenTest: [
    ...ANDROID_TEST_SOURCE,
    "NativeStudyFocusScreenTest.kt",
  ].join("/"),
};

const TEST_NAMES = {
  playerImplementation: "runs diagnostics for native player changes",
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
    shouldRunAndroidVideoPlayerRecording([PLAYER_RECORDER_SCRIPT]),
    true,
  );
});

test(TEST_NAMES.unrelatedChanges, () => {
  assert.equal(
    shouldRunAndroidVideoPlayerRecording([
      MAIN_ACTIVITY,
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
