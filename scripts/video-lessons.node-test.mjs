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

  assert.equal(webVideoIds.length, 11);
  assert.ok(
    webCatalog.includes('id: "administrativo-revisando-questoes-2026"'),
  );
  assert.ok(
    nativeScreen.includes('id = "administrativo-revisando-questoes-2026"'),
  );
  assert.ok(
    webCatalog.includes('videoId: "xRiLMknWCnc"'),
  );
  assert.ok(
    webCatalog.includes('id: "raciocinio-diagramas-logicos-2025"'),
  );
  assert.ok(
    nativeScreen.includes('id = "raciocinio-diagramas-logicos-2025"'),
  );
  assert.ok(
    webCatalog.includes('videoId: "ZV-9m2jVP5M"'),
  );
  assert.ok(
    webCatalog.includes('id: "raciocinio-pf-admin-2025"'),
  );
  assert.ok(
    nativeScreen.includes('id = "raciocinio-pf-admin-2025"'),
  );
  assert.ok(
    webCatalog.includes('videoId: "A6FUDaVeyXE"'),
  );
  assert.ok(
    webCatalog.includes('id: "informatica-alego-seguranca-2025"'),
  );
  assert.ok(
    nativeScreen.includes('id = "informatica-alego-seguranca-2025"'),
  );
  assert.ok(
    webCatalog.includes('videoId: "QEINLqgIILE"'),
  );
  assert.deepEqual(nativeVideoIds, webVideoIds);
});

test("aba de videoaulas abre a tela nativa Compose no Android", () => {
  assert.ok(
    studyArea.includes('sendNativeMessage("open_native_study_video_lessons"'),
  );
  assert.ok(mainActivity.includes('"open_native_study_video_lessons" ->'));
  assert.ok(mainActivity.includes("NativeStudyVideoLessonsScreen("));
  assert.ok(
    nativeScreen.includes("YouTubeEmbedNavigationPolicy.allowsFrameNavigation"),
  );
});
