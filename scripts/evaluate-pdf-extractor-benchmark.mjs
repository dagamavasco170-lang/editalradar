import { readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import {
  extractPdfPages,
  parseExamPages,
  sha256
} from "./import-official-exam-pdf.mjs";

function argument(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

function expectedRange(count) {
  return Array.from({ length: count }, (_, index) => index + 1);
}

function normalizeDoclingPageText(value) {
  const bulletNormalized = String(value ?? "")
    .replace(/^([ \t]*)[-*+]\s+(?=\([A-F]\)|[A-F][).:-])/gim, "$1");

  return bulletNormalized.split("\n").flatMap(line => {
    const markers = [...line.matchAll(/\(([A-E])\)\s+/giu)];
    const labels = markers.map(marker => marker[1].toLowerCase());
    let sequenceStart = -1;
    for (let index = 0; index <= labels.length - 4; index += 1) {
      if (labels.slice(index, index + 4).join("") === "abcd") {
        sequenceStart = index;
        break;
      }
    }
    if (sequenceStart < 0) return [line];

    const sequenceEnd = sequenceStart + (labels[sequenceStart + 4] === "e" ? 5 : 4);
    const sequence = markers.slice(sequenceStart, sequenceEnd);
    const normalized = [];
    const promptPrefix = line.slice(0, sequence[0].index).trim();
    if (promptPrefix) normalized.push(promptPrefix);
    for (let index = 0; index < sequence.length; index += 1) {
      const start = sequence[index].index;
      const end = sequence[index + 1]?.index ?? line.length;
      const optionLine = line.slice(start, end).trim();
      if (optionLine) normalized.push(optionLine);
    }
    return normalized;
  }).join("\n");
}

export function evaluateEngineDocument(document, pages, { documentHash = "a".repeat(64) } = {}) {
  const diagnostics = [];
  const normalizedPages = (Array.isArray(pages) ? pages : [])
    .map((page, index) => ({
      page: Number(page.page ?? page.pageNo ?? index + 1),
      text: normalizeDoclingPageText(page.text)
    }))
    .sort((left, right) => left.page - right.page);

  const rows = parseExamPages(normalizedPages, documentHash, {
    questionFormat: document.questionFormat || "multiple_choice",
    allowNumberedMultipleChoice: true,
    allowBareOptions: false,
    diagnostics
  });
  const numbers = rows
    .map(row => Number(row.source_question_number))
    .filter(number => Number.isInteger(number) && number > 0);
  const counts = new Map();
  for (const number of numbers) counts.set(number, (counts.get(number) || 0) + 1);

  const expected = expectedRange(Number(document.expectedQuestions));
  const extracted = [...new Set(numbers)].sort((a, b) => a - b);
  const missing = expected.filter(number => !counts.has(number));
  const duplicates = [...counts.entries()]
    .filter(([, count]) => count > 1)
    .map(([number]) => number)
    .sort((a, b) => a - b);
  const unexpected = extracted.filter(number => !expected.includes(number));
  const completeOptionSets = rows.filter(row =>
    JSON.stringify((row.options || []).map(option => option.id)) === JSON.stringify(["a", "b", "c", "d", "e"])
  ).length;
  const rejectionReasons = {};
  for (const item of diagnostics) {
    if (item.accepted) continue;
    for (const reason of item.rejectionReasons || []) {
      rejectionReasons[reason] = (rejectionReasons[reason] || 0) + 1;
    }
  }
  const rejectedCandidateDetails = diagnostics
    .filter(item => !item.accepted)
    .slice(0, 200)
    .map(item => ({
      page: item.page ?? null,
      questionNumber: item.questionNumber ?? null,
      startStyle: item.startStyle ?? null,
      rejectionReasons: item.rejectionReasons || [],
      promptLength: item.promptLength ?? null,
      optionCount: item.optionCount ?? null,
      optionIds: item.optionIds || []
    }));

  return {
    expectedQuestions: expected.length,
    extractedQuestionRows: rows.length,
    uniqueQuestions: extracted.length,
    coveragePercent: expected.length ? Number((extracted.length / expected.length * 100).toFixed(1)) : 0,
    completeOptionSets: completeOptionSets,
    optionCompletenessPercent: rows.length ? Number((completeOptionSets / rows.length * 100).toFixed(1)) : 0,
    missing,
    duplicates,
    unexpected,
    rejectedCandidates: diagnostics.filter(item => !item.accepted).length,
    rejectionReasons,
    rejectedCandidateDetails,
    textCharacters: normalizedPages.reduce((sum, page) => sum + page.text.length, 0),
    pageCount: normalizedPages.length,
    complete: missing.length === 0 && duplicates.length === 0 && unexpected.length === 0
      && completeOptionSets === expected.length && rows.length === expected.length
  };
}

async function loadJson(file) {
  return JSON.parse(await readFile(file, "utf8"));
}

async function legacyBaseline(document, pdfPath) {
  try {
    const extraction = await extractPdfPages(pdfPath, document.questionFormat || "multiple_choice", {
      splitColumns: true,
      allowNumberedMultipleChoice: true,
      allowBareOptions: false
    });
    return {
      engine: "legacy-poppler",
      status: "success",
      elapsedSeconds: null,
      extractionMode: extraction.extractionSelection?.mode || "unknown",
      warnings: extraction.warnings || [],
      ...evaluateEngineDocument(document, extraction.pages, {
        documentHash: sha256(document.id + ":legacy-poppler")
      })
    };
  } catch (error) {
    return {
      engine: "legacy-poppler",
      status: "error",
      error: (error?.name || "Error") + ": " + (error?.message || String(error))
    };
  }
}

function renderMarkdown(report) {
  const lines = [
    "# Benchmark de extratores PDF — EditalRadar",
    "",
    "Motor avaliado: **" + report.engine + "**",
    "",
    "| Prova | Esperadas | Únicas extraídas | Cobertura | Alternativas A–E | Faltantes |",
    "|---|---:|---:|---:|---:|---:|"
  ];
  for (const doc of report.documents) {
    const current = doc.engines[report.engine];
    lines.push(
      "| " + doc.name + " | " + doc.expectedQuestions + " | "
      + (current?.uniqueQuestions ?? "—") + " | "
      + (current?.coveragePercent ?? "—") + "% | "
      + (current?.completeOptionSets ?? "—") + " | "
      + (current?.missing?.length ?? "—") + " |"
    );
  }
  lines.push("", "## Comparação com o extrator atual", "");
  lines.push("| Prova | Motor novo | Atual (Poppler + parser) |");
  lines.push("|---|---:|---:|");
  for (const doc of report.documents) {
    const current = doc.engines[report.engine];
    const legacy = doc.engines["legacy-poppler"];
    const format = value => value?.status === "success"
      ? value.uniqueQuestions + "/" + value.expectedQuestions + " (" + value.coveragePercent + "%)"
      : value?.status || "não executado";
    lines.push("| " + doc.name + " | " + format(current) + " | " + format(legacy) + " |");
  }
  lines.push(
    "",
    "Este benchmark não publica nem pré-cadastra questões. Cobertura e alternativas são métricas de extração; o gabarito continua sendo validado separadamente.",
    ""
  );
  return lines.join("\n");
}

async function main() {
  const engine = argument("--engine", "");
  if (!["docling", "paddleocr"].includes(engine)) {
    throw new Error("--engine deve ser docling ou paddleocr");
  }
  const manifestPath = argument("--manifest", "scripts/pdf-extractor-benchmark-sources.json");
  const inputPath = argument("--input", ".cache/pdf-extractor-benchmark/engine-output.json");
  const pdfDir = argument("--pdf-dir", ".cache/pdf-extractor-benchmark/pdfs");
  const outputPath = argument("--output", ".cache/pdf-extractor-benchmark/report.json");
  const manifest = await loadJson(manifestPath);
  const input = await loadJson(inputPath);
  const byId = new Map((input.documents || []).map(document => [document.id, document]));
  const report = {
    schemaVersion: 1,
    engine,
    engineVersion: input.environment?.packages?.[engine === "docling" ? "docling" : "paddleocr"] || null,
    startedAt: input.startedAt,
    finishedAt: input.finishedAt,
    documents: []
  };

  for (const document of manifest.documents) {
    const extracted = byId.get(document.id);
    const pdfPath = path.join(pdfDir, document.id + ".pdf");
    const engineMetrics = extracted?.status === "success"
      ? {
          engine,
          status: "success",
          elapsedSeconds: extracted.elapsedSeconds ?? null,
          ...evaluateEngineDocument(document, extracted.pages, {
            documentHash: sha256(document.id + ":" + engine)
          })
        }
      : { engine, status: "error", error: extracted?.error || "Documento ausente na saída do motor." };

    const legacy = await legacyBaseline(document, pdfPath);
    report.documents.push({
      id: document.id,
      name: document.name,
      expectedQuestions: document.expectedQuestions,
      sourceUrl: document.url,
      engines: {
        [engine]: engineMetrics,
        "legacy-poppler": legacy
      }
    });
  }

  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(report, null, 2), "utf8");
  await writeFile(outputPath.replace(/\.json$/u, ".md"), renderMarkdown(report), "utf8");
  process.stdout.write(renderMarkdown(report) + "\n");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}
