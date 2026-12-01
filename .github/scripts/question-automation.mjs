import process from "node:process";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { buildDailyAutomationRunQuery, orderTopicsFairly } from "../../scripts/question-automation-budget.mjs";
import { MAX_SCHEDULED_TOPICS_PER_BATCH } from "../../supabase/functions/question-factory/gemini-rate-limit.mjs";

const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "";
const DAILY_TOPIC_LIMIT = 8;
const MAX_SOURCE_BYTES = 5 * 1024 * 1024;

// Official-PDF fidelity policy: do not create exam-bank questions from general web articles.
export const GENERAL_WEB_QUESTION_GENERATION_ENABLED = false;
export function shouldRunGeneralWebQuestionGeneration() {
  return GENERAL_WEB_QUESTION_GENERATION_ENABLED;
}

const authHeaders = {
  apikey: SERVICE_KEY,
  "Content-Type": "application/json"
};
// Modern Supabase secret keys are API keys, not JWTs: send them only as apikey.
// Legacy service_role JWTs continue to use both headers for compatibility.
if (!SERVICE_KEY.startsWith("sb_secret_")) {
  authHeaders.Authorization = `Bearer ${SERVICE_KEY}`;
}

async function supabaseRest(path, init = {}) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { ...authHeaders, ...(init.headers || {}) },
    signal: init.signal || AbortSignal.timeout(30000)
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Supabase REST HTTP ${response.status}: ${body.slice(0, 700)}`);
  }
  return body ? JSON.parse(body) : null;
}

const TRANSIENT_FACTORY_STATUSES = new Set([408, 429, 500, 502, 503, 504]);
const MAX_FACTORY_ATTEMPTS = 4;

function isTransientFactoryFailure(status, message = "") {
  return TRANSIENT_FACTORY_STATUSES.has(Number(status))
    || /\b(temporarily unavailable|high demand|rate limit|overloaded|timeout|timed out|HTTP 503|HTTP 429)\b/i.test(String(message));
}

async function callQuestionFactory(payload) {
  let lastError;
  for (let attempt = 1; attempt <= MAX_FACTORY_ATTEMPTS; attempt += 1) {
    let status = 0;
    let retryAfterMs = 0;
    try {
      const response = await fetch(`${SUPABASE_URL}/functions/v1/question-factory`, {
        method: "POST",
        headers: authHeaders,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(720000)
      });
      status = response.status;
      const retryAfter = Number(response.headers.get("Retry-After"));
      if (Number.isFinite(retryAfter) && retryAfter > 0) retryAfterMs = Math.min(retryAfter * 1000, 30000);
      const body = await response.text();
      let result;
      try {
        result = JSON.parse(body);
      } catch {
        lastError = new Error(`question-factory retornou HTTP ${response.status} sem JSON válido: ${body.slice(0, 700)}`);
        if (!isTransientFactoryFailure(status, lastError.message)) throw lastError;
      }
      if (result) {
        if (!response.ok || result.ok !== true) {
          lastError = new Error(result.error || result.message || `question-factory HTTP ${response.status}`);
          if (!isTransientFactoryFailure(status, lastError.message)) throw lastError;
        } else if (result.setup_required) {
          throw new Error(result.message || "Configure GEMINI_API_KEY no Supabase.");
        } else {
          return result;
        }
      }
    } catch (error) {
      lastError = error;
      if (!isTransientFactoryFailure(status, error?.message)) throw error;
    }
    if (attempt >= MAX_FACTORY_ATTEMPTS) break;
    const exponentialDelay = Math.min(30000, 2000 * (2 ** (attempt - 1)));
    const delay = Math.max(retryAfterMs, exponentialDelay) + Math.floor(Math.random() * 500);
    console.warn(`question-factory indisponível (tentativa ${attempt}/${MAX_FACTORY_ATTEMPTS}); nova tentativa em ${delay} ms.`);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  throw lastError || new Error("question-factory falhou após tentativas de recuperação.");
}

function decodeEntities(value) {
  return String(value || "")
    .replace(/&nbsp;|&#160;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;|&#34;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_m, n) => {
      const code = Number(n);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    .replace(/&#x([\da-f]+);/gi, (_m, n) => {
      const code = Number.parseInt(n, 16);
      return Number.isInteger(code) && code >= 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    });
}

function stripTags(value) {
  return decodeEntities(String(value || "")
    .replace(/<(script|style|noscript|svg|iframe|nav|footer|header|aside|form|pre|button|select|option)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(br|\/p|\/div|\/li|\/tr|\/h[1-6]|\/section|\/article|\/main|\/blockquote|\/pre)\b[^>]*>/gi, "\n")
    .replace(/<[^>]*>/g, " "))
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function isTrustedHost(value) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password) return false;
    const host = url.hostname.toLowerCase().replace(/\.$/, "");
    const path = decodeURIComponent(url.pathname).toLowerCase();
    if (/(^|\.)(gov|gov\.br|jus\.br|leg\.br|mp\.br|mil\.br|def\.br)$/.test(host)) return false;
    if (host === "planalto.gov.br" || host.endsWith(".planalto.gov.br")) return false;
    const approvedHosts = [
      "www.politize.com.br", "politize.com.br",
      "pt.wikibooks.org", "pt.wikipedia.org", "pt.wikiversity.org", "pt.wiktionary.org", "pt.wikisource.org",
      "developer.mozilla.org", "docs.python.org", "www.postgresql.org", "doc.rust-lang.org",
      "docs.github.com", "kubernetes.io", "docs.aws.amazon.com", "docs.docker.com", "wikieducator.org", "www.gapminder.org"
    ];
    if (!approvedHosts.includes(host)) return false;
    if (host === "www.postgresql.org" && !path.startsWith("/docs/")) return false;
    if (host === "kubernetes.io" && !path.startsWith("/docs/")) return false;
    if (host === "developer.mozilla.org" && !path.includes("/docs/")) return false;
    if (host === "pt.wikisource.org" && !(path.startsWith("/wiki/o_cortiço/") || path.startsWith("/wiki/dom_casmurro/"))) return false;
    if (host === "www.gapminder.org" && path !== "/teaching/materials/") return false;
    return true;
  } catch { return false; }
}

export function resolveTrustedRedirect(currentUrl, redirectLocation) {
  if (!redirectLocation) throw new Error("A fonte redirecionou sem informar o destino.");
  const nextUrl = new URL(redirectLocation, currentUrl);
  if (nextUrl.protocol !== "https:" || nextUrl.username || nextUrl.password || !isTrustedHost(nextUrl.href)) {
    throw new Error("Redirecionamento para domínio não autorizado.");
  }
  return nextUrl.href;
}

function extractHeadings(html, discipline, currentTopic, sourceUrl) {
  const blacklist = new Set([
    "menu", "conteúdo", "conteudo", "acesso à informação", "acesso a informacao",
    "serviços", "servicos", "governo federal", "navegação", "navegacao",
    "mais notícias", "mais noticias", "veja também", "veja tambem",
    "compartilhe", "buscar no gov.br", "página inicial", "pagina inicial"
  ]);
  const found = new Set();
  const rows = [];
  for (const match of html.matchAll(/<h[1-3]\b[^>]*>([\s\S]*?)<\/h[1-3]\s*>/gi)) {
    const heading = stripTags(match[1]).replace(/\s+/g, " ").trim();
    const normalized = heading.toLocaleLowerCase("pt-BR");
    if (heading.length < 6 || heading.length > 150 || blacklist.has(normalized)) continue;
    if (/^(cap[ií]tulo|t[ií]tulo|se[cç][aã]o)\s+[ivxlcdm\d]+\s*$/i.test(heading)) continue;
    if (normalized === String(currentTopic || "").toLocaleLowerCase("pt-BR")) continue;
    if (found.has(normalized)) continue;
    found.add(normalized);
    rows.push({
      discipline,
      topic: heading,
      difficulty: "Intermediária",
      source_url: sourceUrl,
      source_excerpt: null,
      questions_per_run: 3,
      cadence_days: 1,
      active: true,
      created_by: null
    });
  }
  return rows.slice(0, 40);
}

async function fetchStudyText(sourceUrl) {
  if (!isTrustedHost(sourceUrl)) {
    throw new Error("Fonte fora da lista de sites privados com licença ou permissão de reutilização cadastrada.");
  }
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      // Use curl for the runner's configured network proxy, but never let curl
      // follow redirects automatically: every hop is checked against the
      // HTTPS source allowlist before a second network request is made.
      const marker = "\n__EDITALRADAR_SOURCE_META__";
      let currentUrl = sourceUrl;
      let downloaded = null;

      for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
        const raw = execFileSync("curl", [
          "--fail", "--silent", "--show-error",
          "--connect-timeout", "15", "--max-time", "25",
          "--max-filesize", String(MAX_SOURCE_BYTES),
          "--user-agent", "EditalRadar-GitHub-Automation/1.0",
          "--header", "Accept: text/html, text/plain, application/xhtml+xml;q=0.9",
          "--write-out", marker + "%{content_type}\t%{url_effective}\t%{http_code}\t%{redirect_url}",
          currentUrl
        ], {
          maxBuffer: MAX_SOURCE_BYTES + 128 * 1024,
          timeout: 35000
        });

        const markerBuffer = Buffer.from(marker, "utf8");
        const markerIndex = raw.lastIndexOf(markerBuffer);
        if (markerIndex < 0) throw new Error("Não foi possível validar os metadados da fonte.");
        const meta = raw.subarray(markerIndex + markerBuffer.length).toString("utf8").trim().split("\t");
        const contentType = String(meta[0] || "").toLowerCase();
        const effectiveUrl = String(meta[1] || "");
        const status = Number(meta[2] || 0);

        if ([301, 302, 303, 307, 308].includes(status)) {
          if (redirectCount === 5) throw new Error("A fonte excedeu o limite de cinco redirecionamentos.");
          currentUrl = resolveTrustedRedirect(currentUrl, String(meta[3] || "").trim());
          continue;
        }
        if (status !== 200) throw new Error("Fonte respondeu HTTP " + status + ".");
        if (!isTrustedHost(effectiveUrl)) throw new Error("URL final da fonte não autorizada.");
        if (!(contentType.includes("html") || contentType.startsWith("text/") || contentType.includes("xml"))) {
          throw new Error("Formato não suportado pelo extrator gratuito: " + (contentType || "desconhecido"));
        }
        if (markerIndex > MAX_SOURCE_BYTES) throw new Error("Fonte excede o limite de 5 MB.");

        const charset = contentType.match(/charset=([^;]+)/i)?.[1]?.replace(/["']/g, "").trim() || "utf-8";
        let html;
        try {
          html = new TextDecoder(charset).decode(raw.subarray(0, markerIndex));
        } catch {
          html = new TextDecoder("utf-8").decode(raw.subarray(0, markerIndex));
        }
        const text = stripTags(html);
        if (text.length < 200) throw new Error("A página não contém texto suficiente para elaborar questões.");
        downloaded = { text: text.slice(0, 12000), html, finalUrl: effectiveUrl };
        break;
      }

      if (!downloaded) throw new Error("Não foi possível concluir o download dentro do limite de redirecionamentos.");
      return downloaded;
    } catch (error) {
      lastError = error;
      if (attempt < 3) await new Promise((resolve) => setTimeout(resolve, attempt * 1000));
    }
  }
  throw new Error(String(lastError?.message || lastError || "Falha ao baixar material de estudo licenciado."));
}

function getJwtRole(value) {
  const key = String(value || "");
  if (key.startsWith("sb_secret_")) return "secret";
  if (key.startsWith("sb_publishable_")) return "publishable";
  const parts = key.split(".");
  if (parts.length !== 3) return "unknown";
  try {
    const payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    return typeof payload.role === "string" ? payload.role : "unknown";
  } catch {
    return "unknown";
  }
}

async function main() {
  if (!shouldRunGeneralWebQuestionGeneration()) {
    console.log("Geração de questões por fontes web está pausada até a integração da transcrição fiel de PDFs oficiais.");
    console.log("Esta execução não consulta Supabase nem chama Gemini; nenhuma questão será criada.");
    return;
  }
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY nos GitHub Actions Secrets.");
  }
  const credentialRole = getJwtRole(SERVICE_KEY);
  const isModernSecretKey = SERVICE_KEY.startsWith("sb_secret_");
  if (credentialRole !== "service_role" && !isModernSecretKey) {
    throw new Error(
      "SUPABASE_SERVICE_ROLE_KEY precisa ser uma chave privada de servidor: service_role (JWT legado) ou sb_secret_ (chave secreta atual). " +
      "A credencial configurada foi classificada como " + credentialRole + "; chaves anon e publishable não são aceitas."
    );
  }
  console.log("Autenticação Supabase: " + (isModernSecretKey ? "chave secreta atual via apikey" : "service_role legado via Authorization") + ".");
  console.log("Etapa 1/4: expandindo automaticamente o catálogo de matérias e assuntos.");
  const seed = await callQuestionFactory({ mode: "scheduled", seed_only: true });
  console.log(`Catálogo disponível: ${seed.topics_available || 0} assuntos.`);

  const topicParams = new URLSearchParams({
    select: "id,discipline,topic,source_url,source_excerpt,active,last_run_at,cadence_days,created_at",
    active: "eq.true",
    order: "last_run_at.asc.nullsfirst,created_at.asc,id.asc",
    limit: "1000"
  });
  const topics = await supabaseRest(`study_question_automation_topics?${topicParams.toString()}`);
  const utcStart = new Date();
  utcStart.setUTCHours(0, 0, 0, 0);
  const runParams = buildDailyAutomationRunQuery(utcStart.toISOString(), DAILY_TOPIC_LIMIT);
  const todaysRuns = await supabaseRest(`study_question_automation_runs?${runParams.toString()}`);
  const remaining = Math.max(0, DAILY_TOPIC_LIMIT - (todaysRuns || []).length);
  const runTopicLimit = Math.min(remaining, MAX_SCHEDULED_TOPICS_PER_BATCH);
  if (!remaining) {
    console.log("Limite diário de segurança atingido; novas tentativas ficam para a próxima janela UTC.");
    return;
  }

  const now = Date.now();
  const dueCandidates = (topics || []).filter((topic) => {
    if (!topic.active) return false;
    if (!topic.last_run_at) return true;
    const last = Date.parse(topic.last_run_at);
    const cadence = Math.max(1, Math.min(30, Number(topic.cadence_days) || 1));
    return !Number.isFinite(last) || now - last >= cadence * 86400000;
  });

  // Histórico de 14 dias permite priorizar disciplinas que receberam menos tentativas.
  const historyStart = new Date(now - 14 * 86400000).toISOString();
  const historyParams = new URLSearchParams({
    select: "topic_id,started_at",
    started_at: `gte.${historyStart}`,
    order: "started_at.desc",
    limit: "1000"
  });
  const recentRuns = await supabaseRest(`study_question_automation_runs?${historyParams.toString()}`);
  const fairDueCandidates = orderTopicsFairly(dueCandidates, recentRuns || [], new Date(now), topics || []);
  const disciplineCount = new Set(fairDueCandidates.map((topic) => topic.discipline)).size;
  console.log(`Equilíbrio de matérias: ${disciplineCount} disciplinas com assuntos vencidos; alternância aplicada.`);

  // Intercala disciplinas primeiro e fontes depois; tenta até quatro reservas
  // para substituir páginas indisponíveis sem desperdiçar vagas diárias.
  const candidateQueue = [];
  const selectedHosts = new Set();
  for (const topic of fairDueCandidates) {
    const host = (() => { try { return new URL(topic.source_url).hostname.toLowerCase(); } catch { return ""; } })();
    if (!host || selectedHosts.has(host)) continue;
    candidateQueue.push(topic);
    selectedHosts.add(host);
  }
  for (const topic of fairDueCandidates) {
    if (!candidateQueue.includes(topic)) candidateQueue.push(topic);
  }
  const sourceCandidates = candidateQueue.slice(0, Math.min(candidateQueue.length, runTopicLimit + 4));

  if (!sourceCandidates.length) {
    console.log("Nenhum assunto está vencido neste ciclo. O catálogo continuará sendo ampliado automaticamente.");
    return;
  }

  console.log(`Etapa 2/4: verificando até ${sourceCandidates.length} fontes para preencher ${runTopicLimit} vaga(s) de geração.`);
  const excerptByUrl = new Map();
  const headingRows = [];
  const sourceExcerpts = {};
  const processableIds = [];
  for (const topic of sourceCandidates) {
    if (processableIds.length >= runTopicLimit) break;
    try {
      let source = excerptByUrl.get(topic.source_url);
      if (!source) {
        if (String(topic.source_excerpt || "").trim()) {
          source = { text: String(topic.source_excerpt).trim(), html: "" };
        } else {
          source = await fetchStudyText(topic.source_url);
          excerptByUrl.set(topic.source_url, source);
        }
      }
      if (source.text.length < 200) throw new Error("Trecho da fonte contém menos de 200 caracteres.");
      sourceExcerpts[topic.id] = source.text.slice(0, 12000);
      processableIds.push(topic.id);
      const headings = extractHeadingsFromCache(source, topic);
      headingRows.push(...headings);
      console.log(`Fonte pronta: ${topic.discipline} — ${topic.topic}`);
    } catch (error) {
      console.error(`Fonte ignorada: ${topic.discipline} — ${topic.topic}: ${error.message}`);
    }
  }

  if (headingRows.length) {
    const unique = new Map();
    for (const row of headingRows) {
      unique.set(`${row.discipline}| ${row.topic}| ${row.source_url}`, row);
    }
    const discovered = [...unique.values()];
    const params = new URLSearchParams({ on_conflict: "discipline,topic,source_url" });
    await supabaseRest(`study_question_automation_topics?${params.toString()}`, {
      method: "POST",
      headers: { Prefer: "resolution=ignore-duplicates,return=minimal" },
      body: JSON.stringify(discovered)
    });
    console.log(`Novos subtópicos identificados nas fontes: ${discovered.length} candidato(s).`);
  }

  if (!processableIds.length) {
    throw new Error("Nenhuma fonte oficial pôde ser obtida. Não foram consumidas chamadas do Gemini; confira os links e tente no próximo ciclo.");
  }

  console.log("Etapa 3/4: elaborando questões e solicitando revisão independente ao Gemini.");
  const result = await callQuestionFactory({
    mode: "scheduled",
    topicIds: processableIds,
    sourceExcerpts
  });

  const rows = Array.isArray(result.results) ? result.results : [];
  for (const item of rows) console.log(JSON.stringify(item));
  const totals = rows.reduce((acc, item) => {
    acc.generated += Number(item.generated || 0);
    acc.approved += Number(item.approved || 0);
    acc.manualReview += Number(item.manualReview || 0);
    acc.rejected += Number(item.rejected || 0);
    return acc;
  }, { generated: 0, approved: 0, manualReview: 0, rejected: 0 });
  console.log("Etapa 4/4: relatório");
  console.log(`Assuntos processados: ${result.processed || 0}`);
  console.log(`Assuntos adiados por indisponibilidade temporária: ${result.deferred || 0}`);
  console.log(`Questões geradas: ${totals.generated}`);
  console.log(`Aprovadas automaticamente: ${totals.approved}`);
  console.log(`Retidas para revisão: ${totals.manualReview}`);
  console.log(`Rejeitadas: ${totals.rejected}`);

  const failures = rows.filter((item) => item.status === "failed");
  if (failures.length) throw new Error(`${failures.length} assunto(s) falharam na geração/revisão.`);
}

// Re-extract headings with the specific discipline and topic for each source.
// Cached HTML is retained privately only during this workflow run.
function extractHeadingsFromCache(source, topic) {
  if (!source.html) return [];
  return extractHeadings(source.html, topic.discipline, topic.topic, topic.source_url);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.stack || error?.message || String(error));
    process.exitCode = 1;
  });
}
