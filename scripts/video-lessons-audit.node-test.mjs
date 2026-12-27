import assert from "node:assert/strict";
import test from "node:test";

import {
  auditVideoLessons,
  comparePublishedCatalog,
  fetchPublishedVideoCatalog,
  renderVideoAuditMarkdown,
  shouldFailOnAuditIssues,
  validateVideoCatalog,
} from "./video-lessons-audit.mjs";

const lessons = [
  {
    id: "lesson-one",
    title: "Aula de Direito Administrativo",
    youtubeTitle: "Direito Administrativo para Concursos - Aula Oficial",
    subject: "Direito Administrativo",
    topic: "Atos administrativos",
    channel: "Gran Cursos Online",
    videoId: "Abcdef12345",
    sourceUrl: "https://www.youtube.com/watch?v=Abcdef12345",
  },
  {
    id: "lesson-two",
    title: "Raciocínio lógico para concursos",
    youtubeTitle: "Raciocínio Lógico - Aula Oficial",
    subject: "Raciocínio lógico",
    topic: "Diagramas lógicos",
    channel: "Focus Concursos",
    videoId: "Zyxwvut9876",
    sourceUrl: "https://www.youtube.com/watch?v=Zyxwvut9876",
  },
];

const nativeSource = lessons
  .map((lesson) => 'videoId = "' + lesson.videoId + '"')
  .join("\n");

const remoteCatalog = lessons.map((lesson) => ({
  id: lesson.id,
  title: lesson.title,
  subject: lesson.subject,
  topic: lesson.topic,
  channel: lesson.channel,
  video_id: lesson.videoId,
  source_url: lesson.sourceUrl,
}));

const okResponse = (body, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
});

const youtubeFetch = async (url) => {
  const videoUrl = new URL(url).searchParams.get("url");
  const videoId = new URL(videoUrl).searchParams.get("v");
  const lesson = lessons.find((item) => item.videoId === videoId);
  return okResponse({
    type: "video",
    title: lesson.youtubeTitle,
    author_name: lesson.channel,
    provider_name: "YouTube",
  });
};

test(
  "validates unique IDs, mandatory metadata, source URLs and native parity",
  () => {
    assert.deepEqual(validateVideoCatalog(lessons, nativeSource), []);
    assert.ok(
      validateVideoCatalog(
        [{ ...lessons[0], sourceUrl: "https://youtu.be/Abcdef12345" }],
        nativeSource,
      ).some((issue) => issue.code === "source_url_mismatch"),
    );
    assert.ok(
      validateVideoCatalog(
        [lessons[0], { ...lessons[1], videoId: lessons[0].videoId }],
        nativeSource,
      ).some((issue) => issue.code === "duplicate_video_id"),
    );
    assert.ok(
      validateVideoCatalog(lessons, 'videoId = "Abcdef12345"').some(
        (issue) => issue.code === "native_catalog_mismatch",
      ),
    );
  },
);

test("compares the published Supabase catalog with the web fallback", () => {
  assert.deepEqual(comparePublishedCatalog(lessons, remoteCatalog), []);
  assert.ok(
    comparePublishedCatalog(lessons, [remoteCatalog[0]]).some(
      (issue) => issue.code === "remote_lesson_missing",
    ),
  );
  assert.ok(
    comparePublishedCatalog(lessons, [
      { ...remoteCatalog[0], title: "Título divergente" },
      remoteCatalog[1],
    ]).some((issue) => issue.code === "remote_metadata_mismatch"),
  );
  assert.ok(
    comparePublishedCatalog(lessons, [
      ...remoteCatalog,
      { ...remoteCatalog[0], id: "remote-only" },
    ]).some((issue) => issue.code === "remote_lesson_unmapped"),
  );
});

test(
  "reads only published Supabase lessons with the publishable key",
  async () => {
    let request;
    const rows = await fetchPublishedVideoCatalog({
      supabaseUrl: "https://project.supabase.co",
      publishableKey: "sb_publishable_test_key",
      fetchImpl: async (url, options) => {
        request = { url: new URL(url), options };
        return okResponse(remoteCatalog);
      },
    });

    assert.deepEqual(rows, remoteCatalog);
    assert.equal(request.url.pathname, "/rest/v1/video_lessons");
    assert.equal(request.url.searchParams.get("published"), "eq.true");
    assert.equal(
      request.url.searchParams.get("select"),
      "id,title,subject,topic,channel,video_id,source_url",
    );
    assert.equal(request.options.method, "GET");
    assert.equal(request.options.redirect, "error");
    assert.equal(request.options.headers.apikey, "sb_publishable_test_key");
    assert.equal("Authorization" in request.options.headers, false);

    await assert.rejects(
      fetchPublishedVideoCatalog({
        supabaseUrl: "http://project.supabase.co",
        publishableKey: "key",
        fetchImpl: async () => okResponse([]),
      }),
      /HTTPS/,
    );
  },
);

test(
  "marks metadata as verified without claiming player playback",
  async () => {
    const report = await auditVideoLessons({
      lessons,
      nativeSource,
      remoteCatalog,
      fetchImpl: youtubeFetch,
      sleepImpl: async () => {},
      now: () => new Date("2026-12-26T23:00:00.000Z"),
    });

    assert.equal(report.status, "healthy");
    assert.equal(report.playbackStatus, "not_tested");
    assert.equal(report.summary.webLessons, 2);
    assert.equal(report.summary.publishedLessons, 2);
    assert.equal(report.summary.youtubeMetadataVerified, 2);
    assert.equal(report.summary.youtubeMetadataUnavailable, 0);
    assert.equal(report.verifiedAt, "2026-12-26T23:00:00.000Z");
  },
);

test(
  "accepts editorial catalog titles and detects official YouTube title drift",
  async () => {
    const report = await auditVideoLessons({
      lessons,
      nativeSource,
      remoteCatalog,
      fetchImpl: async (url) => {
        const videoUrl = new URL(url).searchParams.get("url");
        const videoId = new URL(videoUrl).searchParams.get("v");
        const lesson = lessons.find((item) => item.videoId === videoId);
        return okResponse({
          type: "video",
          title:
            videoId === lessons[0].videoId
              ? "Título oficial alterado no YouTube"
              : lesson.youtubeTitle,
          author_name: lesson.channel,
        });
      },
      sleepImpl: async () => {},
    });

    assert.equal(report.status, "attention_required");
    assert.equal(report.summary.youtubeMetadataMismatch, 1);
    assert.ok(
      report.issues.some((issue) => issue.code === "youtube_metadata_mismatch"),
    );
    assert.equal(lessons[0].title, "Aula de Direito Administrativo");
    assert.equal(
      report.lessons[0].expectedYouTubeTitle,
      "Direito Administrativo para Concursos - Aula Oficial",
    );
  },
);

test(
  "retries temporary YouTube failures and reports persistent unavailability",
  async () => {
    let attempts = 0;
    const report = await auditVideoLessons({
      lessons: [lessons[0]],
      nativeSource: nativeSource.split("\n")[0],
      remoteCatalog: [remoteCatalog[0]],
      fetchImpl: async () => {
        attempts += 1;
        return okResponse({}, 503);
      },
      maxAttempts: 2,
      sleepImpl: async () => {},
    });

    assert.equal(attempts, 2);
    assert.equal(report.status, "attention_required");
    assert.equal(report.summary.youtubeMetadataUnavailable, 1);
    assert.ok(
      report.issues.some(
        (issue) => issue.code === "youtube_metadata_unavailable",
      ),
    );
  },
);

test(
  "keeps Supabase outage visible and still checks YouTube metadata",
  async () => {
    const report = await auditVideoLessons({
      lessons: [lessons[0]],
      nativeSource: nativeSource.split("\n")[0],
      remoteError: new Error("Supabase sem resposta"),
      fetchImpl: youtubeFetch,
      sleepImpl: async () => {},
    });

    assert.equal(report.status, "attention_required");
    assert.equal(report.summary.youtubeMetadataVerified, 1);
    assert.ok(
      report.issues.some(
        (issue) => issue.code === "remote_catalog_unavailable",
      ),
    );
  },
);

test("renders an explicit limitation for embedding and playback", () => {
  const markdown = renderVideoAuditMarkdown({
    status: "healthy",
    verifiedAt: "2026-12-26T23:00:00.000Z",
    summary: {
      webLessons: 1,
      publishedLessons: 1,
      youtubeMetadataVerified: 1,
      youtubeMetadataMismatch: 0,
      youtubeMetadataUnavailable: 0,
    },
    lessons: [
      {
        lessonId: lessons[0].id,
        actualTitle: lessons[0].title,
        actualChannel: lessons[0].channel,
        status: "verified",
        sourceUrl: lessons[0].sourceUrl,
      },
    ],
    issues: [],
    limitations: [
      "HTTP 200 no endpoint oEmbed confirma que os metadados públicos foram " +
        "disponibilizados, não que o player consiga reproduzir.",
    ],
  });

  assert.match(markdown, /não que o player consiga reproduzir/i);
});

test(
  "escapes untrusted YouTube metadata before rendering GitHub Markdown",
  () => {
    const markdown = renderVideoAuditMarkdown({
      status: "healthy",
      verifiedAt: "2026-12-26T23:00:00.000Z",
      summary: {
        webLessons: 1,
        publishedLessons: null,
        youtubeMetadataVerified: 1,
        youtubeMetadataMismatch: 0,
        youtubeMetadataUnavailable: 0,
      },
      lessons: [
        {
          lessonId: "lesson-one",
          actualTitle:
            "Título\n| [link](https://evil.test) **bold** <img src=x>",
          actualChannel: "Canal\n<script>alert(1)</script>",
          status: "verified",
          sourceUrl: lessons[0].sourceUrl,
        },
      ],
      issues: [],
      limitations: [],
    });

    assert.match(markdown, /\*\*Catálogo publicado:\*\* não consultado/);
    assert.equal(
      markdown.split("\n").filter((line) => line.startsWith("|")).length,
      3,
    );
    assert.doesNotMatch(markdown, /<img|<script>|\[link\]/i);
    assert.match(markdown, /&lt;img src=x&gt;/);
    assert.ok(markdown.includes("&lt;script&gt;"));
    assert.ok(markdown.includes("alert\\(1\\)"));
    assert.ok(markdown.includes("&lt;/script&gt;"));
    assert.ok(markdown.includes("\\|"));
  },
);

test("requires an official YouTube title baseline for every lesson", () => {
  const issues = validateVideoCatalog(
    [{ ...lessons[0], youtubeTitle: " " }],
    nativeSource.split("\n")[0],
  );

  assert.ok(
    issues.some(
      (issue) =>
        issue.code === "missing_metadata" && issue.lessonId === lessons[0].id,
    ),
  );
});

test(
  "keeps YouTube findings non-blocking but fails catalog and Supabase errors",
  () => {
    const report = (issues) => ({ status: "attention_required", issues });

    assert.equal(
      shouldFailOnAuditIssues({ status: "healthy", issues: [] }, "false"),
      false,
    );
    assert.equal(
      shouldFailOnAuditIssues(
        report([{ code: "youtube_metadata_mismatch" }]),
        "false",
      ),
      false,
    );
    assert.equal(
      shouldFailOnAuditIssues(
        report([{ code: "youtube_metadata_unavailable" }]),
        "false",
      ),
      false,
    );
    assert.equal(
      shouldFailOnAuditIssues(
        report([{ code: "remote_catalog_unavailable" }]),
        "false",
      ),
      true,
    );
    assert.equal(
      shouldFailOnAuditIssues(
        report([{ code: "native_catalog_mismatch" }]),
        "false",
      ),
      true,
    );
    assert.equal(
      shouldFailOnAuditIssues(
        report([{ code: "youtube_metadata_mismatch" }]),
        "true",
      ),
      true,
    );
    const emptyAttentionReport = {
      status: "attention_required",
      issues: [],
    };
    assert.equal(shouldFailOnAuditIssues(emptyAttentionReport, "false"), true);
    assert.equal(shouldFailOnAuditIssues(null, "false"), true);
  },
);
