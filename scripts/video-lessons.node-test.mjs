import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";

const readProjectFile = (path) =>
  readFile(new URL(path, import.meta.url), "utf8");

const [webCatalog, nativeScreen, studyArea, mainActivity] = await Promise.all([
  readProjectFile("../src/lib/video-lessons.js"),
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/study/NativeStudyVideoLessonsScreen.kt",
  ),
  readProjectFile("../src/StudyArea.jsx"),
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/MainActivity.kt",
  ),
]);

test("catálogos de videoaulas web e Compose permanecem sincronizados", () => {
  const webVideoIds = [
    ...webCatalog.matchAll(/videoId: "([A-Za-z0-9_-]{11})"/g),
  ].map((match) => match[1]);
  const nativeVideoIds = [
    ...nativeScreen.matchAll(/videoId = "([A-Za-z0-9_-]{11})"/g),
  ].map((match) => match[1]);

  assert.equal(webVideoIds.length, 6);
  assert.deepEqual(nativeVideoIds, webVideoIds);
});

test("aba de videoaulas abre a tela nativa Compose no Android", () => {
  assert.ok(
    studyArea.includes('sendNativeMessage("open_native_study_video_lessons"'),
  );
  assert.ok(mainActivity.includes('"open_native_study_video_lessons" ->'));
  assert.ok(mainActivity.includes("NativeStudyVideoLessonsScreen("));
  if (
    !nativeScreen.includes(
      "YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading",
    )
  ) {
    throw new Error(
      "Android video player must apply the main-frame navigation policy.",
    );
  }
  if (
    !nativeScreen.includes(
      "https://dagamavasco170-lang.github.io/editalradar/",
    )
  ) {
    throw new Error(
      "Android video player must use the EditalRadar HTTPS origin.",
    );
  }
});
