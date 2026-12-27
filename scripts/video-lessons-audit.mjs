import { createHash } from "node:crypto";
import { appendFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";

import { videoLessons } from "../src/lib/video-lessons.js";

const YOUTUBE_OEMBED_URL = "https://www.youtube.com/oembed";
const DEFAULT_TIMEOUT_MS = 12_000;
const RETRYABLE_HTTP_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const NATIVE_CATALOG_PATH =
  "android/app/src/main/java/br/com/editalradar/app/study/" +
  "NativeStudyVideoLessonsScreen.kt";

const normalizeMetadata = (value) =>
  String(value ?? "")
    .normalize("NFKC")
    .replace(/\s+/g, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");

const safeErrorMessage = (error) =>
  String(error?.message || error || "Erro desconhecido")
    .replace(/[\r\n\t]+/g, " ")
    .slice(0, 240);

function createIssue(code, message, lessonId = null) {
  return { code, message, ...(lessonId ? { lessonId } : {}) };
}

export function validateVideoCatalog(lessons = [], nativeSource = "") {
  const issues = [];
  const ids = new Set();
  const videoIds = new Set();

  if (!Array.isArray(lessons) || lessons.length === 0) {
    issues.push(
      createIssue("empty_catalog", "O catálogo web não contém videoaulas."),
    );
    return issues;
  }

  for (const lesson of lessons) {
    const id = String(lesson?.id || "").trim();
    const videoId = String(lesson?.videoId || "").trim();
    const requiredFields = [
      "title",
      "subject",
      "topic",
      "channel",
      "youtubeTitle",
      "sourceUrl",
    ];

    if (!id) {
      issues.push(
        createIssue("missing_lesson_id", "Aula sem identificador estável."),
      );
      continue;
    }

    if (ids.has(id)) {
      issues.push(
        createIssue("duplicate_lesson_id", "ID de aula duplicado.", id),
      );
    }
    ids.add(id);

    for (const field of requiredFields) {
      if (!String(lesson?.[field] || "").trim()) {
        issues.push(
          createIssue(
            "missing_metadata",
            "O campo obrigatório " + field + " está vazio.",
            id,
          ),
        );
      }
    }

    if (!/^[A-Za-z0-9_-]{11}$/.test(videoId)) {
      issues.push(
        createIssue(
          "invalid_video_id",
          "O identificador do YouTube deve conter exatamente " +
            "11 caracteres válidos.",
          id,
        ),
      );
    } else if (videoIds.has(videoId)) {
      issues.push(
        createIssue(
          "duplicate_video_id",
          "O ID do YouTube está associado a mais de uma aula.",
          id,
        ),
      );
    }
    if (videoId) videoIds.add(videoId);

    const expectedUrl = videoId
      ? "https://www.youtube.com/watch?v=" + videoId
      : "";
    if (lesson?.sourceUrl !== expectedUrl) {
      issues.push(
        createIssue(
          "source_url_mismatch",
          "A URL de origem não corresponde ao ID do YouTube.",
          id,
        ),
      );
    }
  }

  const nativeIds = [
    ...String(nativeSource || "").matchAll(
      /videoId\s*=\s*"([A-Za-z0-9_-]{11})"/g,
    ),
  ].map((match) => match[1]);
  const webIds = lessons.map((lesson) => String(lesson?.videoId || ""));

  if (
    nativeIds.length !== webIds.length ||
    nativeIds.some((videoId, index) => videoId !== webIds[index])
  ) {
    issues.push(
      createIssue(
        "native_catalog_mismatch",
        "Os IDs ou a ordem do catálogo Android nativo diferem do catálogo web.",
      ),
    );
  }

  return issues;
}

export function comparePublishedCatalog(webLessons = [], remoteRows = []) {
  const issues = [];
  if (!Array.isArray(remoteRows)) {
    return [
      createIssue(
        "invalid_remote_catalog",
        "A resposta do catálogo publicado no Supabase não é uma lista.",
      ),
    ];
  }

  const localById = new Map(webLessons.map((lesson) => [lesson.id, lesson]));
  const remoteById = new Map();

  for (const row of remoteRows) {
    const id = String(row?.id || "").trim();
    if (!id) {
      issues.push(
        createIssue("remote_missing_id", "Há um registro publicado sem ID."),
      );
      continue;
    }
    if (remoteById.has(id)) {
      issues.push(
        createIssue(
          "remote_duplicate_id",
          "ID duplicado no catálogo publicado.",
          id,
        ),
      );
      continue;
    }
    remoteById.set(id, row);
  }

  for (const [id, lesson] of localById) {
    const remote = remoteById.get(id);
    if (!remote) {
      issues.push(
        createIssue(
          "remote_lesson_missing",
          "A aula não está no catálogo publicado do Supabase.",
          id,
        ),
      );
      continue;
    }

    const fields = [
      ["title", "title"],
      ["subject", "subject"],
      ["topic", "topic"],
      ["channel", "channel"],
      ["videoId", "video_id"],
      ["sourceUrl", "source_url"],
    ];

    for (const [localField, remoteField] of fields) {
      if (
        String(lesson?.[localField] ?? "") !==
        String(remote?.[remoteField] ?? "")
      ) {
        issues.push(
          createIssue(
            "remote_metadata_mismatch",
            "O campo " +
              localField +
              " diverge entre o catálogo web e o Supabase.",
            id,
          ),
        );
      }
    }
  }

  for (const id of remoteById.keys()) {
    if (!localById.has(id)) {
      issues.push(
        createIssue(
          "remote_lesson_unmapped",
          "Há uma aula publicada sem fallback web/Android.",
          id,
        ),
      );
    }
  }

  return issues;
}

export async function fetchPublishedVideoCatalog({
  supabaseUrl,
  publishableKey,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
}) {
  if (!supabaseUrl || !publishableKey) {
    throw new Error(
      "Configure VITE_SUPABASE_URL e VITE_SUPABASE_PUBLISHABLE_KEY " +
        "para validar o catálogo publicado.",
    );
  }

  let baseUrl;
  try {
    baseUrl = new URL(supabaseUrl);
  } catch {
    throw new Error("VITE_SUPABASE_URL inválida.");
  }
  if (baseUrl.protocol !== "https:" || baseUrl.username || baseUrl.password) {
    throw new Error(
      "O endereço do Supabase precisa usar HTTPS sem credenciais embutidas.",
    );
  }

  const endpoint = new URL("/rest/v1/video_lessons", baseUrl.origin);
  endpoint.searchParams.set(
    "select",
    "id,title,subject,topic,channel,video_id,source_url",
  );
  endpoint.searchParams.set("published", "eq.true");
  endpoint.searchParams.set("order", "id.asc");

  const response = await fetchImpl(endpoint, {
    method: "GET",
    redirect: "error",
    headers: {
      apikey: publishableKey,
      Accept: "application/json",
    },
    signal: AbortSignal.timeout(timeoutMs),
  });

  if (!response.ok) {
    throw new Error(
      "Supabase respondeu HTTP " +
        response.status +
        " ao consultar video_lessons.",
    );
  }

  const rows = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error(
      "Supabase retornou um formato inesperado para video_lessons.",
    );
  }
  return rows;
}

async function fetchYouTubeMetadata(lesson, options) {
  const { fetchImpl, timeoutMs, maxAttempts, retryDelayMs, sleepImpl } =
    options;
  const url = new URL(YOUTUBE_OEMBED_URL);
  url.searchParams.set("url", lesson.sourceUrl);
  url.searchParams.set("format", "json");

  let lastError = null;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        redirect: "error",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (!response.ok) {
        const message =
          "YouTube oEmbed respondeu HTTP " + response.status + ".";
        if (
          RETRYABLE_HTTP_STATUSES.has(response.status) &&
          attempt < maxAttempts
        ) {
          await sleepImpl(retryDelayMs * attempt);
          continue;
        }
        return {
          lessonId: lesson.id,
          catalogTitle: lesson.title,
          expectedYouTubeTitle: lesson.youtubeTitle,
          videoId: lesson.videoId,
          sourceUrl: lesson.sourceUrl,
          status: "unavailable",
          httpStatus: response.status,
          error: message,
        };
      }

      const metadata = await response.json();
      const mismatches = [];
      if (metadata?.type !== "video") mismatches.push("type");
      const expectedYouTubeTitle = String(lesson.youtubeTitle || "").trim();
      if (
        normalizeMetadata(metadata?.title) !==
        normalizeMetadata(expectedYouTubeTitle)
      ) {
        mismatches.push("youtubeTitle");
      }
      if (
        normalizeMetadata(metadata?.author_name) !==
        normalizeMetadata(lesson.channel)
      ) {
        mismatches.push("channel");
      }

      return {
        lessonId: lesson.id,
        catalogTitle: lesson.title,
        expectedYouTubeTitle,
        videoId: lesson.videoId,
        sourceUrl: lesson.sourceUrl,
        status: mismatches.length ? "metadata_mismatch" : "verified",
        httpStatus: response.status,
        actualTitle: String(metadata?.title || "").slice(0, 240),
        actualChannel: String(metadata?.author_name || "").slice(0, 160),
        mismatches,
      };
    } catch (error) {
      lastError = error;
      if (attempt < maxAttempts) {
        await sleepImpl(retryDelayMs * attempt);
      }
    }
  }

  return {
    lessonId: lesson.id,
    videoId: lesson.videoId,
    sourceUrl: lesson.sourceUrl,
    status: "unavailable",
    httpStatus: null,
    error: safeErrorMessage(lastError),
  };
}

async function mapWithConcurrency(items, concurrency, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(items.length, Math.max(1, concurrency));

  await Promise.all(
    Array.from({ length: workerCount }, async () => {
      while (true) {
        const index = nextIndex;
        nextIndex += 1;
        if (index >= items.length) return;
        results[index] = await mapper(items[index], index);
      }
    }),
  );

  return results;
}

export async function auditVideoLessons({
  lessons = videoLessons,
  nativeSource = "",
  remoteCatalog = null,
  remoteError = null,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  concurrency = 4,
  maxAttempts = 2,
  retryDelayMs = 750,
  sleepImpl = (milliseconds) =>
    new Promise((resolvePromise) => setTimeout(resolvePromise, milliseconds)),
  now = () => new Date(),
} = {}) {
  const issues = validateVideoCatalog(lessons, nativeSource);

  if (remoteError) {
    issues.push(
      createIssue("remote_catalog_unavailable", safeErrorMessage(remoteError)),
    );
  } else if (Array.isArray(remoteCatalog)) {
    issues.push(...comparePublishedCatalog(lessons, remoteCatalog));
  } else {
    issues.push(
      createIssue(
        "remote_catalog_not_checked",
        "O catálogo publicado no Supabase não foi consultado.",
      ),
    );
  }

  const metadataResults = await mapWithConcurrency(
    lessons.filter((lesson) =>
      /^[A-Za-z0-9_-]{11}$/.test(String(lesson?.videoId || "")),
    ),
    concurrency,
    (lesson) =>
      fetchYouTubeMetadata(lesson, {
        fetchImpl,
        timeoutMs,
        maxAttempts,
        retryDelayMs,
        sleepImpl,
      }),
  );

  for (const result of metadataResults) {
    if (result.status === "unavailable") {
      issues.push(
        createIssue(
          "youtube_metadata_unavailable",
          result.error ||
            "Não foi possível obter metadados públicos do YouTube.",
          result.lessonId,
        ),
      );
    } else if (result.status === "metadata_mismatch") {
      issues.push(
        createIssue(
          "youtube_metadata_mismatch",
          "Metadados do YouTube divergem nos campos: " +
            result.mismatches.join(", ") +
            ".",
          result.lessonId,
        ),
      );
    }
  }

  const summary = {
    webLessons: lessons.length,
    publishedLessons: Array.isArray(remoteCatalog)
      ? remoteCatalog.length
      : null,
    youtubeMetadataVerified: metadataResults.filter(
      (item) => item.status === "verified",
    ).length,
    youtubeMetadataMismatch: metadataResults.filter(
      (item) => item.status === "metadata_mismatch",
    ).length,
    youtubeMetadataUnavailable: metadataResults.filter(
      (item) => item.status === "unavailable",
    ).length,
    catalogIssues: issues.filter((item) => !item.code.startsWith("youtube_"))
      .length,
  };
  const status = issues.length ? "attention_required" : "healthy";
  const verifiedAt = now().toISOString();
  const fingerprint = createHash("sha256")
    .update(
      JSON.stringify({
        status,
        issues,
        metadataResults: metadataResults.map((item) => ({
          lessonId: item.lessonId,
          status: item.status,
          actualTitle: item.actualTitle || null,
          actualChannel: item.actualChannel || null,
          httpStatus: item.httpStatus,
        })),
      }),
    )
    .digest("hex");

  return {
    schemaVersion: 1,
    status,
    verifiedAt,
    fingerprint,
    playbackStatus: "not_tested",
    summary,
    issues,
    lessons: metadataResults,
    limitations: [
      "HTTP 200 no endpoint oEmbed confirma que os metadados públicos foram " +
        "disponibilizados, não que o player consiga reproduzir o vídeo em " +
        "todos os dispositivos ou regiões.",
      "As regras do proprietário, restrições de idade, região, login e " +
        "incorporação podem impedir a reprodução; a abertura direta " +
        "continua sendo o fallback.",
      "O monitor é somente leitura: não altera, exclui, despublica ou " +
        "substitui aulas automaticamente.",
    ],
  };
}

function escapeMarkdownTableCell(value) {
  return String(value ?? "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/\[/g, "\\[")
    .replace(/\]/g, "\\]")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\*/g, "\\*")
    .replace(/_/g, "\\_")
    .replace(/`/g, "\\`")
    .trim();
}

export function shouldFailOnAuditIssues(
  report,
  value = process.env.VIDEO_LESSONS_AUDIT_FAIL_ON_ISSUES,
) {
  if (!report || !Array.isArray(report.issues)) return true;
  if (report.status === "healthy") return report.issues.length > 0;
  if (report.status !== "attention_required" || value !== "false") return true;
  if (report.issues.length === 0) return true;

  return report.issues.some(
    (issue) =>
      typeof issue?.code !== "string" || !issue.code.startsWith("youtube_"),
  );
}

export function renderVideoAuditMarkdown(report) {
  const lines = [
    "# Auditoria automática das videoaulas",
    "",
    "**Resultado:** " +
      (report.status === "healthy" ? "saudável" : "requer revisão"),
    "**Verificado em:** " + report.verifiedAt,
    "**Catálogo web:** " + report.summary.webLessons,
    "**Catálogo publicado:** " +
      (report.summary.publishedLessons == null
        ? "não consultado"
        : report.summary.publishedLessons),
    "**Metadados YouTube:** " +
      report.summary.youtubeMetadataVerified +
      " confirmados; " +
      report.summary.youtubeMetadataMismatch +
      " divergentes; " +
      report.summary.youtubeMetadataUnavailable +
      " indisponíveis.",
    "",
    "| Aula no catálogo | Título oficial esperado | Título no YouTube | " +
      "Canal retornado | Resultado | URL |",
    "|---|---|---|---|---|---|",
  ];

  for (const lesson of report.lessons) {
    const catalogTitle = escapeMarkdownTableCell(
      lesson.catalogTitle || lesson.lessonId,
    );
    const expectedTitle = escapeMarkdownTableCell(
      lesson.expectedYouTubeTitle || "não definido",
    );
    const actualTitle = escapeMarkdownTableCell(
      lesson.actualTitle || "indisponível",
    );
    const channel = escapeMarkdownTableCell(lesson.actualChannel || "—");
    lines.push(
      "| " +
        catalogTitle +
        " | " +
        expectedTitle +
        " | " +
        actualTitle +
        " | " +
        channel +
        " | " +
        lesson.status +
        " | [YouTube](" +
        lesson.sourceUrl +
        ") |",
    );
  }

  lines.push("", "## Pendências");
  if (report.issues.length === 0) {
    lines.push(
      "",
      "Nenhuma divergência de catálogo ou metadados foi encontrada.",
    );
  } else {
    for (const issue of report.issues) {
      lines.push(
        "- **" +
          issue.code +
          (issue.lessonId ? " · " + issue.lessonId : "") +
          ":** " +
          issue.message,
      );
    }
  }

  lines.push("", "## Limites da verificação", "");
  for (const limitation of report.limitations) lines.push("- " + limitation);
  lines.push("");
  return lines.join("\n");
}

async function main() {
  const nativeSource = await readFile(resolve(NATIVE_CATALOG_PATH), "utf8");
  let remoteCatalog = null;
  let remoteError = null;

  try {
    remoteCatalog = await fetchPublishedVideoCatalog({
      supabaseUrl: process.env.VITE_SUPABASE_URL,
      publishableKey: process.env.VITE_SUPABASE_PUBLISHABLE_KEY,
    });
  } catch (error) {
    remoteError = error;
  }

  const report = await auditVideoLessons({
    lessons: videoLessons,
    nativeSource,
    remoteCatalog,
    remoteError,
  });
  const outputDirectory = resolve(
    process.env.VIDEO_LESSONS_AUDIT_DIR || ".cache",
  );
  const jsonPath = resolve(outputDirectory, "video-lessons-audit.json");
  const markdownPath = resolve(outputDirectory, "video-lessons-audit.md");
  const markdown = renderVideoAuditMarkdown(report);

  await mkdir(dirname(jsonPath), { recursive: true });
  await writeFile(jsonPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(markdownPath, markdown, "utf8");

  if (process.env.GITHUB_STEP_SUMMARY) {
    await appendFile(process.env.GITHUB_STEP_SUMMARY, markdown + "\n", "utf8");
  }
  if (process.env.GITHUB_OUTPUT) {
    await appendFile(
      process.env.GITHUB_OUTPUT,
      [
        "status=" + report.status,
        "issue_count=" + report.issues.length,
        "fingerprint=" + report.fingerprint,
        "",
      ].join("\n"),
      "utf8",
    );
  }

  console.log(markdown);
  console.log("Relatório JSON: " + jsonPath);
  console.log("Relatório Markdown: " + markdownPath);

  if (shouldFailOnAuditIssues(report)) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  main().catch((error) => {
    console.error(
      "Falha ao executar a auditoria de videoaulas:",
      safeErrorMessage(error),
    );
    process.exitCode = 1;
  });
}
