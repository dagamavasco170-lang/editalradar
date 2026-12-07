import { describe, expect, it, vi } from "vitest";
import {
  loadPublishedVideoLessons,
  loadRemoteVideoLessonProgress,
  saveRemoteVideoLessonProgress,
  searchYouTubeVideoLessons,
} from "./video-lessons-remote.js";

function queryClient(rows = []) {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    upsert: vi.fn(() => Promise.resolve({ error: null })),
    then: (resolve) => resolve({ data: rows, error: null }),
  };
  return { from: vi.fn(() => query), query };
}

describe("remote video lesson data", () => {
  it("maps only published catalog records returned by the RLS-protected query", async () => {
    const client = queryClient([
      {
        id: "portugues-classes-palavras",
        title: "Classes de palavras",
        subject: "Língua Portuguesa",
        topic: "Classes",
        channel: "Canal",
        video_id: "jotiPMGFOqo",
        description: "",
        source_url: "https://www.youtube.com/watch?v=jotiPMGFOqo",
        board: null,
        exam_name: null,
      },
    ]);
    const result = await loadPublishedVideoLessons(client);

    expect(result.error).toBeNull();
    expect(result.data[0].videoId).toBe("jotiPMGFOqo");
    expect(client.query.eq).toHaveBeenCalledWith("published", true);
  });

  it("maps progress to stable video IDs and completion state", async () => {
    const client = queryClient([
      {
        video_id: "jotiPMGFOqo",
        completed_at: "2026-12-07T12:00:00Z",
        last_opened_at: null,
        last_position_seconds: 45,
      },
    ]);
    const result = await loadRemoteVideoLessonProgress(client, "user-1");

    expect(result.data).toEqual([
      {
        videoId: "jotiPMGFOqo",
        watched: true,
        lastOpenedAt: null,
        lastPositionSeconds: 45,
      },
    ]);
    expect(client.query.eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("upserts progress only for a valid YouTube video ID", async () => {
    const client = queryClient();
    const result = await saveRemoteVideoLessonProgress(
      client,
      "user-1",
      "jotiPMGFOqo",
      { watched: true, opened: true, lastPositionSeconds: 75 },
    );

    expect(result.error).toBeNull();
    expect(client.query.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        user_id: "user-1",
        video_id: "jotiPMGFOqo",
        last_position_seconds: 75,
      }),
      { onConflict: "user_id,video_id" },
    );
    expect(
      await saveRemoteVideoLessonProgress(client, "user-1", "bad", {}),
    ).toHaveProperty("error");
  });

  it("invokes the authenticated server-side YouTube search function", async () => {
    const client = {
      functions: {
        invoke: vi.fn().mockResolvedValue({
          data: {
            videos: [
              {
                videoId: "jotiPMGFOqo",
                title: "Aula",
                channel: "Canal",
                sourceUrl: "https://www.youtube.com/watch?v=jotiPMGFOqo",
              },
            ],
          },
          error: null,
        }),
      },
    };
    const result = await searchYouTubeVideoLessons(client, {
      query: "crase",
      subject: "Língua Portuguesa",
    });

    expect(client.functions.invoke).toHaveBeenCalledWith(
      "search-video-lessons",
      {
        body: {
          query: "crase",
          subject: "Língua Portuguesa",
          board: "",
        },
      },
    );
    expect(result.data[0].videoId).toBe("jotiPMGFOqo");
  });
});
