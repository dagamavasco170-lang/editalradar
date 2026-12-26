import { describe, expect, it } from "vitest";
import {
  buildYouTubeEmbedUrl,
  getYouTubeVideoId,
  loadVideoLessonProgress,
  saveVideoLessonProgress,
  videoProgressStorageKey,
  videoLessons,
} from "./video-lessons.js";

describe("YouTube video lesson helpers", () => {
  it("includes the verified Focus lesson in the visitor fallback without duplicates", () => {
    const lesson = videoLessons.find(
      (item) => item.id === "administrativo-principios-2026",
    );
    const title =
      "Direito Administrativo para Concursos | Princípios da Administração " +
      "Pública - Teoria Completa";

    expect(lesson).toMatchObject({
      title,
      subject: "Direito Administrativo",
      topic: "Princípios da Administração Pública",
      channel: "Focus Concursos",
      videoId: "9-W-v3V0Iz8",
      sourceUrl: "https://www.youtube.com/watch?v=9-W-v3V0Iz8",
    });
    expect(
      videoLessons.filter((item) => item.videoId === "9-W-v3V0Iz8"),
    ).toHaveLength(1);
  });

  it("contains four newly verified lessons with unique YouTube IDs", () => {
    const added = [
      {
        id: "administrativo-revisando-questoes-2026",
        videoId: "xRiLMknWCnc",
        channel: "Gran Cursos Online",
        subject: "Direito Administrativo",
      },
      {
        id: "raciocinio-diagramas-logicos-2025",
        videoId: "ZV-9m2jVP5M",
        channel: "Gran Cursos Online",
        subject: "Raciocínio lógico",
      },
      {
        id: "raciocinio-pf-admin-2025",
        videoId: "A6FUDaVeyXE",
        channel: "Gran Cursos Online",
        subject: "Raciocínio lógico",
      },
      {
        id: "informatica-alego-seguranca-2025",
        videoId: "QEINLqgIILE",
        channel: "Gran Cursos Online",
        subject: "Informática",
      },
    ];

    expect(videoLessons).toHaveLength(11);
    for (const expected of added) {
      expect(
        videoLessons.find((lesson) => lesson.id === expected.id),
      ).toMatchObject(expected);
    }
    expect(new Set(videoLessons.map((lesson) => lesson.videoId)).size).toBe(11);
  });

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
