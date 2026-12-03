#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { normalizeSupabaseProjectUrl } from "./automatic-official-exam-ingestion.mjs";

const BASE = normalizeSupabaseProjectUrl(process.env.SUPABASE_URL);
const KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
const HEADERS = { apikey: KEY, Authorization: "Bearer " + KEY };

function toPositiveInteger(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function classifyOrphan(question, imports, answerQuestionIds = new Set()) {
  const fingerprint = String(question?.source_fingerprint || "").toLowerCase();
  const hash = String(question?.source_document_sha256 || "").toLowerCase();
  const page = toPositiveInteger(question?.source_page);
  const questionNumber = toPositiveInteger(question?.source_question_number);
  const examYear = toPositiveInteger(question?.exam_year);
  const board = String(question?.board || "").trim();
  const examName = String(question?.exam_name || "").trim();
  const fingerprintCandidates = imports.filter(row =>
    fingerprint && String(row?.fingerprint || "").toLowerCase() === fingerprint
  );
  const pageCandidates = imports.filter(row =>
    hash && /^[a-f0-9]{64}$/.test(hash)
    && String(row?.source_document_sha256 || "").toLowerCase() === hash
    && toPositiveInteger(row?.source_page) === page
    && page !== null
  );
  const metadataCandidates = pageCandidates.filter(row =>
    board && String(row?.board || "").trim() === board
    && examName && String(row?.exam_name || "").trim() === examName
    && examYear !== null && toPositiveInteger(row?.exam_year) === examYear
  );
  const exactLocatorCandidates = metadataCandidates.filter(row =>
    questionNumber !== null
    && toPositiveInteger(row?.source_question_number) === questionNumber
  );

  let classification = "no_document_page_candidate";
  if (fingerprintCandidates.length) classification = "fingerprint_candidate";
  else if (exactLocatorCandidates.length === 1) classification = "unique_exact_locator_candidate_requires_pdf_review";
  else if (exactLocatorCandidates.length > 1) classification = "multiple_exact_locator_candidates";
  else if (metadataCandidates.length === 1) classification = "unique_page_metadata_candidate_requires_pdf_review";
  else if (metadataCandidates.length > 1) classification = "ambiguous_page_metadata_candidates";
  else if (pageCandidates.length) classification = "page_only_candidate_requires_manual_review";

  return {
    questionId: Number(question.id),
    board: question.board,
    examName: question.exam_name,
    examYear: examYear,
    sourceDocumentSha256: hash || null,
    sourcePage: page,
    sourceQuestionNumber: questionNumber,
    fingerprint: fingerprint || null,
    hasAnswer: answerQuestionIds.has(Number(question.id)),
    classification,
    fingerprintCandidateImportIds: fingerprintCandidates.map(row => Number(row.id)),
    pageCandidateCount: pageCandidates.length,
    metadataCandidateCount: metadataCandidates.length,
    exactLocatorCandidateCount: exactLocatorCandidates.length,
    candidates: metadataCandidates.map(row => ({
      importId: Number(row.id),
      questionNumber: toPositiveInteger(row.source_question_number),
      status: row.status,
      publishedQuestionId: row.published_question_id == null ? null : Number(row.published_question_id)
    })),
    safeToAutolink: false,
    reviewRequirement: "Compare the complete statement, every alternative, page image and official answer key visually against the exact source PDF before creating any association."
  };
}

export function buildOrphanAudit(questions, imports, answers) {
  const answerQuestionIds = new Set((answers || []).map(row => Number(row.question_id)));
  const fingerprintSet = new Set((imports || [])
    .map(row => String(row.fingerprint || "").toLowerCase())
    .filter(Boolean));
  const orphans = (questions || [])
    .filter(question => !fingerprintSet.has(String(question.source_fingerprint || "").toLowerCase()))
    .map(question => classifyOrphan(question, imports || [], answerQuestionIds))
    .sort((a, b) => a.questionId - b.questionId);

  const summary = {
    orphanCount: orphans.length,
    withAnswer: orphans.filter(row => row.hasAnswer).length,
    missingAnswer: orphans.filter(row => !row.hasAnswer).length,
    fingerprintCandidates: orphans.filter(row => row.fingerprintCandidateImportIds.length).length,
    pageCandidates: orphans.filter(row => row.pageCandidateCount > 0).length,
    uniquePageMetadataCandidates: orphans.filter(row => row.classification === "unique_page_metadata_candidate_requires_pdf_review").length,
    ambiguousPageMetadataCandidates: orphans.filter(row => row.classification === "ambiguous_page_metadata_candidates").length,
    exactLocatorCandidates: orphans.filter(row => row.exactLocatorCandidateCount > 0).length,
    safeAutomaticAssociations: 0
  };
  return { generatedAt: new Date().toISOString(), summary, orphans };
}

async function getAll(resource) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; offset < 100000; offset += pageSize) {
    const separator = resource.includes("?") ? "&" : "?";
    const url = BASE + "/rest/v1/" + resource + separator + "limit=" + pageSize + "&offset=" + offset;
    const response = await fetch(url, {
      method: "GET",
      headers: { ...HEADERS, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(30000)
    });
    const body = await response.text();
    if (!response.ok) throw new Error("Supabase read HTTP " + response.status + ": " + body.slice(0, 400));
    const page = body ? JSON.parse(body) : [];
    if (!Array.isArray(page)) throw new Error("Resposta REST inesperada; auditoria interrompida.");
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
  throw new Error("Auditoria excedeu o teto de 100.000 linhas; nenhum resultado parcial foi gravado.");
}

export async function runOrphanAudit() {
  if (!BASE || !KEY) throw new Error("Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para a consulta somente leitura.");
  const [questions, imports, answers] = await Promise.all([
    getAll("study_questions?select=id,board,exam_name,exam_year,source_document_sha256,source_page,source_question_number,source_fingerprint&origin=eq.exam_import&review_status=eq.manual_review&published=eq.false"),
    getAll("study_exam_question_imports?select=id,board,exam_name,exam_year,source_document_sha256,source_page,source_question_number,fingerprint,status,published_question_id"),
    getAll("study_question_answers?select=question_id")
  ]);
  return buildOrphanAudit(questions, imports, answers);
}

export function escapeMarkdownTableCell(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/\|/g, "\\|")
    .replace(/[\r\n]+/g, " ");
}

function markdownReport(report) {
  const lines = [
    "# Auditoria somente leitura — questões oficiais órfãs",
    "",
    "Nenhuma associação, transcrição, alternativa, resposta ou status foi alterado.",
    "",
    "## Resumo",
    "",
    ...Object.entries(report.summary).map(([key, value]) => "- " + key + ": " + value),
    "",
    "## Candidatas por hash e página",
    "",
    "| ID da questão | Concurso | Página | Nº original | Candidatas na página | Candidatas com metadados iguais | Candidatas por número exato | Tem resposta | Classificação |",
    "|---:|---|---:|---:|---:|---:|---:|---|---|",
    ...report.orphans.map(row => "| " + [
      row.questionId,
      row.examName ?? "",
      row.sourcePage ?? "",
      row.sourceQuestionNumber ?? "",
      row.pageCandidateCount,
      row.metadataCandidateCount,
      row.exactLocatorCandidateCount,
      row.hasAnswer ? "sim" : "não",
      row.classification
    ].map(escapeMarkdownTableCell).join(" | ") + " |"),
    "",
    "## Regras de revisão",
    "",
    "- Correspondência por hash e página não comprova que o texto pertence àquela importação.",
    "- Não associar automaticamente itens com número original divergente ou candidatas múltiplas.",
    "- Não completar gabaritos ausentes por contexto, modelo ou padrão de banca.",
    "- Conferir enunciado, todas as alternativas, elementos visuais e gabarito na prova/PDF oficial.",
    ""
  ];
  return lines.join("\n");
}

async function main() {
  const report = await runOrphanAudit();
  await mkdir(".cache", { recursive: true });
  await writeFile(path.join(".cache", "official-question-orphan-audit.json"), JSON.stringify(report, null, 2) + "\n", { mode: 0o600 });
  await writeFile(path.join(".cache", "official-question-orphan-audit.md"), markdownReport(report), { mode: 0o600 });
  console.log(JSON.stringify(report.summary, null, 2));
  console.log("Relatórios somente leitura gravados em .cache/official-question-orphan-audit.{json,md}");
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch(error => { console.error(error.message || error); process.exitCode = 1; });
}
