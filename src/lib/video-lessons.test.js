import { describe, expect, it } from "vitest";
import {
  buildYouTubeEmbedUrl,
  getYouTubeVideoId,
  loadVideoLessonProgress,
  saveVideoLessonProgress,
  videoProgressStorageKey,
} from "./video-lessons.js";

describe("YouTube video lesson helpers", () => {
  it("extracts video IDs only from supported YouTube URL formats", () => {
    expect(
      getYouTubeVideoId("https://www.youtube.com/watch?v=jotiPMGFOqo"),
    ).toBe("jotiPMGFOqo");
    expect(getYouTubeVideoId("https://youtu.be/jotiPMGFOqo")).toBe(
      "jotiPMGFOqo",
    );
    expect(getYouTubeVideoId("https://www.youtube.com/embed/jotiPMGFOqo")).toBe(
      "jotiPMGFOqo",
    );
    expect(getYouTubeVideoId("https://youtube.com/shorts/jotiPMGFOqo")).toBe(
      "jotiPMGFOqo",
    );
    expect(
      getYouTubeVideoId("https://youtube.com.evil.test/watch?v=jotiPMGFOqo"),
    ).toBeNull();
    expect(getYouTubeVideoId("javascript:alert(1)")).toBeNull();
  });

  it("builds a privacy-enhanced embed URL with the trusted origin", () => {
    const url = new URL(
      buildYouTubeEmbedUrl("jotiPMGFOqo", "https://editalradar.com.br"),
    );
    expect(url.origin).toBe("https://www.youtube-nocookie.com");
    expect(url.pathname).toBe("/embed/jotiPMGFOqo");
    expect(url.searchParams.get("origin")).toBe("https://editalradar.com.br");
    expect(buildYouTubeEmbedUrl("not-valid")).toBeNull();
  });

  it("handles unavailable local storage without crashing", () => {
    const blockedStorage = {
      getItem: () => {
        throw new Error("Storage unavailable");
      },
      setItem: () => {
        throw new Error("Storage unavailable");
      },
    };

    expect(loadVideoLessonProgress("user-1", blockedStorage)).toEqual({
      watched: [],
      lastVideoId: null,
    });
    expect(
      saveVideoLessonProgress("user-1", { watched: [] }, blockedStorage),
    ).toBe(false);
  });

  it("persists only known lesson IDs per account", () => {
    const values = new Map();
    const storage = {
      getItem: (key) => values.get(key) || null,
      setItem: (key, value) => values.set(key, value),
    };

    saveVideoLessonProgress(
      "user-1",
      {
        watched: ["portugues-ortografia", "unknown", "portugues-ortografia"],
        lastVideoId: "raciocinio-proposicoes",
      },
      storage,
    );

    expect(values.has(videoProgressStorageKey("user-1"))).toBe(true);
    expect(loadVideoLessonProgress("user-1", storage)).toEqual({
      watched: ["portugues-ortografia"],
      lastVideoId: "raciocinio-proposicoes",
    });
  });
});
