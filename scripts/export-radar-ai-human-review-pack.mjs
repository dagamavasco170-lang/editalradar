#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import { buildHumanReviewPack } from "../src/radar-ai/human-review-pack.js";

const PROJECT_URL = "https://xrdtqbatynoofkjtjgeq.supabase.co";
const DEFAULT_OUTPUT = ".cache/radar-ai-human-review-pack.json";

function parseArgs(argv) {
  const args = { limit: 30, seed: "radar-ai-human-review-v1", output: DEFAULT_OUTPUT };
  for (let index = 0; index < argv.length; index += 1) {
    const key = argv[index];
    if (key === "--limit") args.limit = Number(argv[++index]);
    else if (key === "--seed") args.seed = String(argv[++index] ?? "");
    else if (key === "--output") args.output = String(argv[++index] ?? "");
    else if (key === "--help") args.help = true;
    else throw new Error(`Argumento não reconhecido: ${key}`);
  }
  if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 100) {
    throw new Error("--limit deve ser um inteiro entre 1 e 100.");
  }
  if (!args.seed.trim()) throw new Error("--seed não pode ser vazio.");
  const output = path.resolve(args.output);
  const cacheRoot = path.resolve(".cache") + path.sep;
  if (!output.startsWith(cacheRoot)) {
    throw new Error("Por segurança, o arquivo de saída deve permanecer dentro de .cache/.");
  }
  args.output = output;
  return args;
}

function createReadOnlyClient() {
  const url = String(process.env.SUPABASE_URL || "");
  const key = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
  if (url !== PROJECT_URL || !key) {
    throw new Error("Configure SUPABASE_URL do projeto EditalRadar e SUPABASE_SERVICE_ROLE_KEY.");
  }

  // The service-role credential is privileged. Enforce GET/HEAD at the HTTP
  // boundary so this export command cannot mutate Supabase even if a future
  // refactor accidentally adds an insert/update/upsert/delete call.
  const allowedPaths = new Set([
    "/rest/v1/study_exam_question_imports",
    "/rest/v1/radar_ai_training_examples",
  ]);
  const readOnlyFetch = (input, init = {}) => {
    const requestMethod = input instanceof Request ? input.method : "GET";
    const method = String(init.method || requestMethod).toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      throw new Error(`Exportação somente leitura bloqueou método HTTP ${method}.`);
    }
    const requestUrl = new URL(input instanceof Request ? input.url : String(input));
    if (requestUrl.origin !== PROJECT_URL || !allowedPaths.has(requestUrl.pathname)) {
      throw new Error("Exportação bloqueou uma URL fora das duas tabelas autorizadas do EditalRadar.");
    }
    return fetch(input, init);
  };

  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
    global: {
      fetch: readOnlyFetch,
      headers: { "X-EditalRadar-Tool": "human-review-pack-read-only-export" },
    },
  });
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write("Uso: npm run export:radar-ai-human-review-pack -- [--limit 30] [--seed valor] [--output .cache/arquivo.json]\n");
    return;
  }
  const supabase = createReadOnlyClient();
  const [importsResult, trainingResult] = await Promise.all([
    supabase.from("study_exam_question_imports")
      .select("id,published_question_id,board,exam_name,exam_year,discipline,topic,difficulty,role_name,source_url,exam_pdf_url,gabarito_source_url,gabarito_document_sha256,source_document_sha256,source_page,source_question_number,prompt,options,suggested_answer,rights_basis,official_release_verified,rights_review_status,status,source_page_image_path")
      .eq("status", "published")
      .eq("rights_review_status", "accepted")
      .eq("rights_basis", "official_publication")
      .eq("official_release_verified", true)
      .not("published_question_id", "is", null)
      .limit(2000),
    supabase.from("radar_ai_training_examples")
      .select("source_question_id")
      .not("source_question_id", "is", null)
      .limit(5000),
  ]);
  if (importsResult.error) throw new Error("Falha ao ler importações publicadas: " + importsResult.error.message);
  if (trainingResult.error) throw new Error("Falha ao verificar sobreposição com treinamento: " + trainingResult.error.message);
  if ((importsResult.data || []).length >= 2000 || (trainingResult.data || []).length >= 5000) {
    throw new Error("Limite de leitura atingido; exportação interrompida para evitar amostra parcial.");
  }

  const usedQuestionIds = (trainingResult.data || []).map(row => row.source_question_id);
  const pack = buildHumanReviewPack(importsResult.data || [], usedQuestionIds, args);
  if (!pack.cases.length) throw new Error("Nenhuma questão elegível e fora do treinamento foi encontrada.");
  await mkdir(path.dirname(args.output), { recursive: true });
  await writeFile(args.output, JSON.stringify(pack, null, 2) + "\n", { encoding: "utf8", mode: 0o600, flag: "wx" });
  process.stdout.write(JSON.stringify({
    output: args.output,
    selected: pack.selection.selected,
    byExam: pack.selection.byExam,
    excludedTrainingOverlap: usedQuestionIds.length,
    databaseWrites: 0,
    httpMethodsAllowed: ["GET", "HEAD"],
  }, null, 2) + "\n");
}

main().catch(error => {
  process.stderr.write((error?.message || String(error)) + "\n");
  process.exitCode = 1;
});
