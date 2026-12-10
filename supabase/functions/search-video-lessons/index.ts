import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const MAX_REQUEST_BODY_CHARS = 4_000;
const allowedOrigins = new Set([
  "https://dagamavasco170-lang.github.io",
  "http://localhost:5173",
]);

const responseHeaders = (origin: string | null) => {
  const headers = new Headers({
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "private, no-store",
    Vary: "Origin",
  });

  if (origin && allowedOrigins.has(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set(
      "Access-Control-Allow-Headers",
      "authorization, x-client-info, apikey, content-type",
    );
    headers.set("Access-Control-Allow-Methods", "POST, OPTIONS");
  }

  return headers;
};

const json = (body: unknown, status = 200, origin: string | null = null) =>
  new Response(JSON.stringify(body), {
    status,
    headers: responseHeaders(origin),
  });

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin");

  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: responseHeaders(origin) });
  }
  if (origin && !allowedOrigins.has(origin)) {
    return json({ error: "origin_not_allowed" }, 403, origin);
  }
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405, origin);
  }

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return json({ error: "unauthorized" }, 401, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const apiKey = Deno.env.get("YOUTUBE_DATA_API_KEY");
  if (!supabaseUrl || !anonKey) {
    return json({ error: "server_not_configured" }, 503, origin);
  }
  if (!apiKey) {
    return json({ error: "youtube_search_not_configured" }, 503, origin);
  }

  const supabase = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();
  if (authError || !user) {
    return json({ error: "unauthorized" }, 401, origin);
  }

  const declaredLength = Number(req.headers.get("content-length") || 0);
  if (Number.isFinite(declaredLength) && declaredLength > MAX_REQUEST_BODY_CHARS) {
    return json({ error: "payload_too_large" }, 413, origin);
  }
  let body: { query?: unknown; subject?: unknown; board?: unknown };
  try {
    const raw = await req.text();
    if (raw.length > MAX_REQUEST_BODY_CHARS) {
      return json({ error: "payload_too_large" }, 413, origin);
    }
    body = JSON.parse(raw);
  } catch {
    return json({ error: "invalid_json" }, 400, origin);
  }
  if (!body || typeof body !== "object") {
    return json({ error: "invalid_search_parameters" }, 400, origin);
  }

  const query = typeof body.query === "string" ? body.query.trim() : "";
  const subject = typeof body.subject === "string" ? body.subject.trim() : "";
  const board = typeof body.board === "string" ? body.board.trim() : "";
  if (
    query.length < 2 ||
    query.length > 120 ||
    subject.length > 100 ||
    board.length > 100
  ) {
    return json({ error: "invalid_search_parameters" }, 400, origin);
  }

  const { data: withinQuota, error: quotaError } = await supabase.rpc(
    "consume_video_lesson_search_quota",
  );
  if (quotaError) {
    return json({ error: "search_quota_unavailable" }, 503, origin);
  }
  if (withinQuota !== true) {
    return json({ error: "search_rate_limited" }, 429, origin);
  }

  const searchTerms = [query, subject, board, "concurso"]
    .filter(Boolean)
    .join(" ");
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
    return json({ error: "youtube_provider_unavailable" }, 502, origin);
  }
  if (!response.ok) {
    return json(
      { error: "youtube_provider_error", provider_status: response.status },
      502,
      origin,
    );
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
  const items: YouTubeSearchItem[] = Array.isArray(payload.items)
    ? payload.items
    : [];
  const videos = items.flatMap((item) => {
    const videoId = item?.id?.videoId;
    const snippet = item?.snippet;
    if (typeof videoId !== "string" || !/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      return [];
    }
    if (
      !snippet ||
      typeof snippet.title !== "string" ||
      typeof snippet.channelTitle !== "string"
    ) {
      return [];
    }

    return [
      {
        videoId,
        title: snippet.title.slice(0, 180),
        channel: snippet.channelTitle.slice(0, 160),
        description:
          typeof snippet.description === "string"
            ? snippet.description.slice(0, 500)
            : "",
        publishedAt:
          typeof snippet.publishedAt === "string" ? snippet.publishedAt : null,
        thumbnailUrl: "https://i.ytimg.com/vi/" + videoId + "/hqdefault.jpg",
        sourceUrl: "https://www.youtube.com/watch?v=" + videoId,
      },
    ];
  });

  return json({ videos }, 200, origin);
});
