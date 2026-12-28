import assert from "node:assert/strict";
import test from "node:test";

import {
  shouldRunAndroidVideoPlayerRecording,
} from "./android-video-player-recording-detection.mjs";

test(
  "runs the player diagnostic when native player implementation changes",
  () => {
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyVideoLessonsScreen.kt",
      ]),
      true,
    );
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
      ]),
      true,
    );
  },
);

test(
  "runs the player diagnostic when playback tests, manifest, or Android build configuration changes",
  () => {
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "android/app/src/androidTest/java/br/com/editalradar/app/study/NativeStudyVideoPlayerRecordingTest.kt",
      ]),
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
      shouldRunAndroidVideoPlayerRecording([
        "scripts/android-video-player-record.sh",
      ]),
      true,
    );
  },
);

test(
  "does not run the player diagnostic for unrelated native screens or web changes",
  () => {
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "android/app/src/main/java/br/com/editalradar/app/MainActivity.kt",
        "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyFocusScreen.kt",
        "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyFocusTimerState.kt",
        "android/app/src/androidTest/java/br/com/editalradar/app/study/NativeStudyFocusScreenTest.kt",
        "src/StudyArea.jsx",
        "src/StudyArea.test.jsx",
      ]),
      false,
    );
  },
);

test(
  "normalizes relative separators and rejects invalid path values",
  () => {
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "./android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
      ]),
      true,
    );
    assert.equal(
      shouldRunAndroidVideoPlayerRecording([
        "../android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
        "",
        null,
      ]),
      false,
    );
    assert.equal(
      shouldRunAndroidVideoPlayerRecording("android/app/build.gradle"),
      false,
    );
  },
);
