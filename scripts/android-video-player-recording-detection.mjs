import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const VIDEO_PLAYER_RECORDING_PATHS = new Set([
  "android/app/src/main/AndroidManifest.xml",
  "android/app/src/main/java/br/com/editalradar/app/study/NativeStudyVideoLessonsScreen.kt",
  "android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
  "android/app/src/androidTest/java/br/com/editalradar/app/study/NativeStudyVideoPlayerRecordingTest.kt",
  "android/app/build.gradle",
  "android/build.gradle",
  "android/settings.gradle",
  "android/gradle.properties",
  "scripts/android-video-player-record.sh",
]);

export function shouldRunAndroidVideoPlayerRecording(changedPaths) {
  if (!Array.isArray(changedPaths)) return false;

  return changedPaths.some((candidate) => {
    if (typeof candidate !== "string" || candidate.trim() === "") return false;
    const normalized = candidate
      .trim()
      .replace(/\\/g, "/")
      .replace(/^\.\/+/, "");
    const hasInvalidSegment = normalized
      .split("/")
      .some((segment) => segment === ".." || segment === ".");

    if (normalized.startsWith("/") || hasInvalidSegment) return false;

    return VIDEO_PLAYER_RECORDING_PATHS.has(normalized);
  });
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const shouldRecord = shouldRunAndroidVideoPlayerRecording(
    process.argv.slice(2),
  );
  process.stdout.write(`${shouldRecord}\n`);
}
