export async function loadPublishedVideoLessons(client) {
  if (!client) {
    return { data: null, error: new Error("Supabase indisponível") };
  }

  const { data, error } = await client
    .from("video_lessons")
    .select(
      "id,title,subject,topic,channel,video_id,description,source_url,board,exam_name",
    )
    .eq("published", true)
    .order("subject", { ascending: true })
    .order("topic", { ascending: true });

  if (error) return { data: null, error };

  return {
    data: (data || []).map((row) => ({
      id: row.id,
      title: row.title,
      subject: row.subject,
      topic: row.topic,
      channel: row.channel,
      videoId: row.video_id,
      description: row.description || "",
      sourceUrl: row.source_url,
      board: row.board || "",
      examName: row.exam_name || "",
    })),
    error: null,
  };
}

export async function loadRemoteVideoLessonProgress(client, userId) {
  if (!client || !userId) return { data: null, error: null };

  const { data, error } = await client
    .from("video_lesson_progress")
    .select("video_id,completed_at,last_opened_at,last_position_seconds")
    .eq("user_id", userId)
    .order("last_opened_at", { ascending: false, nullsFirst: false });

  if (error) return { data: null, error };

  return {
    data: (data || []).map((row) => ({
      videoId: row.video_id,
      watched: Boolean(row.completed_at),
      lastOpenedAt: row.last_opened_at,
      lastPositionSeconds: row.last_position_seconds || 0,
    })),
    error: null,
  };
}

export async function saveRemoteVideoLessonProgress(
  client,
  userId,
  videoId,
  { watched, opened = false, lastPositionSeconds = 0 } = {},
) {
  if (!client || !userId || !/^[A-Za-z0-9_-]{11}$/.test(videoId || "")) {
    return { error: new Error("Dados de progresso inválidos") };
  }

  const now = new Date().toISOString();
  const { error } = await client.from("video_lesson_progress").upsert(
    {
      user_id: userId,
      video_id: videoId,
      completed_at:
        typeof watched === "boolean" ? (watched ? now : null) : undefined,
      last_opened_at: opened ? now : undefined,
      last_position_seconds: Math.max(
        0,
        Math.min(86400, Math.floor(lastPositionSeconds)),
      ),
      updated_at: now,
    },
    { onConflict: "user_id,video_id" },
  );

  return { error: error || null };
}

export async function searchYouTubeVideoLessons(
  client,
  { query, subject = "", board = "" },
) {
  if (!client) {
    return {
      data: null,
      error: new Error("Entre na sua conta para pesquisar aulas."),
    };
  }

  const { data, error } = await client.functions.invoke(
    "search-video-lessons",
    {
      body: { query, subject, board },
    },
  );

  if (error) return { data: null, error };

  const videos = Array.isArray(data?.videos) ? data.videos : [];
  return {
    data: videos.map((video) => ({
      id: "youtube-" + video.videoId,
      title: video.title,
      subject: subject || "Resultados do YouTube",
      topic: query,
      channel: video.channel,
      videoId: video.videoId,
      description: video.description || "",
      sourceUrl: video.sourceUrl,
      thumbnailUrl: video.thumbnailUrl,
      isSearchResult: true,
    })),
    error: null,
  };
}
