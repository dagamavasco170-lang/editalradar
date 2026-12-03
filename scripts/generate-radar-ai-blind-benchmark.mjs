#!/usr/bin/env node
import { readFile, mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { buildBlindTutorRequest, createBlindTutorRecord } from "../src/radar-ai/blind-tutor-benchmark.js";

const MODEL_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite:generateContent";
function parseArgs(argv) {
  const args = { input: ".cache/radar-ai-human-review-pack.json", output: ".cache/radar-ai-blind-responses.json", limit: 30 };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--input") args.input = String(argv[++i] || "");
    else if (argv[i] === "--output") args.output = String(argv[++i] || "");
    else if (argv[i] === "--limit") args.limit = Number(argv[++i]);
    else if (argv[i] === "--help") args.help = true;
    else throw new Error("Argumento não reconhecido: " + argv[i]);
  }
  for (const key of ["input", "output"]) {
    const absolute = path.resolve(args[key]);
    if (!absolute.startsWith(path.resolve(".cache") + path.sep)) throw new Error("Arquivos devem permanecer em .cache/.");
    args[key] = absolute;
  }
  if (!Number.isInteger(args.limit) || args.limit < 1 || args.limit > 100) throw new Error("--limit deve estar entre 1 e 100.");
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write("Uso: GEMINI_API_KEY=... node scripts/generate-radar-ai-blind-benchmark.mjs [--input .cache/pacote.json] [--output .cache/respostas-cegas.json] [--limit 30]\n");
    return;
  }
  const apiKey = String(process.env.GEMINI_API_KEY || "");
  if (!apiKey) throw new Error("Configure GEMINI_API_KEY no ambiente local; nunca grave a chave no pacote.");
  const pack = JSON.parse(await readFile(args.input, "utf8"));
  if (pack.purpose !== "human-reviewed-tutor-evaluation-only" || !Array.isArray(pack.cases)) {
    throw new Error("Arquivo de entrada não é um pacote válido de revisão humana.");
  }
  const eligible = pack.cases.filter(item => item.split === "test" && item.question).slice(0, args.limit);
  if (!eligible.length) throw new Error("Nenhum caso elegível.");
  const records = [];
  for (const testCase of eligible) {
    // buildBlindTutorRequest has an explicit allowlist; no gold key or source metadata enters the API request.
    const request = buildBlindTutorRequest(testCase);
    const response = await fetch(MODEL_ENDPOINT, {
      method: "POST",
      headers: { "x-goog-api-key": apiKey, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify(request),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error("Gemini recusou o caso " + testCase.id + " (HTTP " + response.status + "); geração interrompida.");
    const text = (payload?.candidates?.[0]?.content?.parts || []).map(part => typeof part.text === "string" ? part.text : "").join("").trim();
    let parsed;
    try { parsed = JSON.parse(text); } catch { throw new Error("Resposta JSON inválida no caso " + testCase.id + "; geração interrompida."); }
    records.push(createBlindTutorRecord(testCase, parsed));
  }
  const output = {
    schemaVersion: 1,
    purpose: "blind-tutor-benchmark-responses",
    generatedAt: new Date().toISOString(),
    sourcePack: path.basename(args.input),
    generationMode: "question-only-no-answer-key",
    records,
    safeguards: { databaseWrites: 0, studentDataIncluded: false, goldAnswerSentToModel: false, reviewerDecisionsPrefilled: false },
  };
  await mkdir(path.dirname(args.output), { recursive: true });
  await writeFile(args.output, JSON.stringify(output, null, 2) + "\n", { encoding: "utf8", mode: 0o600, flag: "wx" });
  process.stdout.write(JSON.stringify({ output: args.output, generated: records.length, model: records[0].model, databaseWrites: 0, goldAnswerSentToModel: false }, null, 2) + "\n");
}
main().catch(error => { process.stderr.write((error?.message || String(error)) + "\n"); process.exitCode = 1; });
