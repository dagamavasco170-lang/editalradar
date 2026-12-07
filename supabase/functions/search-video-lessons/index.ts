import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "private, no-store" },
  });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "unauthorized" }, 401);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const apiKey = Deno.env.get("YOUTUBE_DATA_API_KEY");
  if (!supabaseUrl || !anonKey) return json({ error: "server_not_configured" }, 503);
  if (!apiKey) return json({ error: "youtube_search_not_configured" }, 503);

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await supabase.auth.getUser();
  if (authError || !user) return json({ error: "unauthorized" }, 401);

  let body: { query?: unknown; subject?: unknown; board?: unknown };
  try { body = await req.json(); } catch { return json({ error: "invalid_json" }, 400); }
  const query = typeof body.query === "string" ? body.query.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const board = typeof body.board === "string" ? body.board.trim() : "";
  if (query.length < 2 || query.length > 120 || subject.length > 100 || board.length > 100) {
    return json({ error: "invalid_search_parameters" }, 400);
  }

  const { data: withinQuota, error: quotaError } = await supabase.rpc(
    "consume_video_lesson_search_quota",
  );
  if (quotaError) return json({ error: "search_quota_unavailable" }, 503);
  if (withinQuota !== true) return json({ error: "search_rate_limited" }, 429);

  const searchTerms = [query, subject, board, "concurso"].filter(Boolean).join(" ");
  const url = new URL("https://www.googleapis.com/youtube/v3/search");
  url.search = new URLSearchParams({
    key: apiKey,
    part: "snippet",
    type: "video",
    videoEmbeddable: "true",
    videoSyndicated: "true",
    safeSearch: "moderate",
    maxResults: "10",
    q: searchTerms,
    relevanceLanguage: "pt",
    regionCode: "BR",
  }).toString();

  let response: Response;
  try {
    response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  } catch {
    return json({ error: "youtube_provider_unavailable" }, 502);
  }
  if (!response.ok) {
    return json({ error: "youtube_provider_error", provider_status: response.status }, 502);
  }
  const payload = await response.json();
  type YouTubeSearchItem = {
    id?: { videoId?: unknown };
    snippet?: {
      title?: unknown;
      channelTitle?: unknown;
      description?: unknown;
      publishedAt?: unknown;
    };
  };
  const items: YouTubeSearchItem[] = Array.isArray(payload.items) ? payload.items : [];
  const videos = items.flatMap((item) => {
    const videoId = item?.id?.videoId;
    const snippet = item?.snippet;
    if (typeof videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) return [];
    if (
      !snippet ||
      typeof snippet.title !== "string" ||
      typeof snippet.channelTitle !== "string"
    ) return [];
    return [{
      videoId,
      title: snippet.title.slice(0, 180),
      channel: snippet.channelTitle.slice(0, 160),
      description: typeof snippet.description === "string" ? snippet.description.slice(0, 500) : "",
      publishedAt: typeof snippet.publishedAt === "string" ? snippet.publishedAt : null,
      thumbnailUrl: "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
      sourceUrl: "https://www.youtube.com/watch?v=" + videoId,
    }];
  });
  return json({ videos });
});
