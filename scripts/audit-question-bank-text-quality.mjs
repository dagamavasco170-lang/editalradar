#!/usr/bin/env node
import { constants as fsConstants, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { mkdtemp, open, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import {
  fetchOfficialResource,
  isDefinitiveAnswerKey,
  parseOfficialAnswerKeyVariants,
  selectAnswerKeySection
} from "./automatic-official-exam-ingestion.mjs";
import {
  extractPdfPages,
  findPortugueseDictionarySegmentation,
  hasMissingSpacesAfterPunctuation,
  MAX_PDF_BYTES,
  parseExamPages,
  sha256
} from "./import-official-exam-pdf.mjs";

const EXPECTED_SUPABASE_ORIGIN = "https://xrdtqbatynoofkjtjgeq.supabase.co";
const SUPABASE_URL = EXPECTED_SUPABASE_ORIGIN;
const SERVICE_KEY = String(process.env.SUPABASE_SERVICE_ROLE_KEY || "");
const MAX_ROWS = 5000;
const MAX_SOURCE_DOCUMENTS = 100;
const TABLE_SELECTS = Object.freeze({
  study_questions: "id,prompt,options,explanation,published,origin,review_status,board,exam_name,exam_year,source_url,source_document_sha256,source_page,source_question_number",
  study_exam_question_imports: "published_question_id,board,exam_name,exam_year,exam_pdf_url,source_document_sha256,source_page,source_question_number,status"
});
const AUDIT_OUTPUT_JSON = ".cache/question-bank-text-quality-report.json";

export function validateSupabaseBaseUrl(value) {
  let url;
  try {
    url = new URL(String(value || ""));
  } catch {
    throw new Error("SUPABASE_URL não é uma URL válida.");
  }
  if (url.protocol !== "https:" || url.origin !== EXPECTED_SUPABASE_ORIGIN
    || url.pathname !== "/" || url.username || url.password || url.search || url.hash) {
    throw new Error("SUPABASE_URL não corresponde ao projeto EditalRadar permitido.");
  }
  return url;
}

const OFFICIAL_EXAM_SOURCE_METADATA = Object.freeze(
  JSON.parse(readFileSync(new URL("./official-exam-sources.json", import.meta.url), "utf8"))
);
const OFFICIAL_EXAM_SOURCE_BY_PDF = new Map(
  OFFICIAL_EXAM_SOURCE_METADATA
    .filter(source => source?.exam_url && source?.answer_key_url)
    .map(source => [String(source.exam_url), source])
);

export function getOfficialExamSourceMetadata(examPdfUrl) {
  return OFFICIAL_EXAM_SOURCE_BY_PDF.get(String(examPdfUrl || "")) || null;
}

export function getKnownOfficialAnswerKeyUrl(examPdfUrl) {
  return getOfficialExamSourceMetadata(examPdfUrl)?.answer_key_url || null;
}

export function getOfficialQuestionNumberLimit(examPdfUrl) {
  const expectedCount = Number(getOfficialExamSourceMetadata(examPdfUrl)?.answer_key_expected_count);
  return Number.isInteger(expectedCount) && expectedCount > 0 ? expectedCount : null;
}

const normalizeAuditAnswerKeyRole = value => String(value || "")
  .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g, " ").trim();

export function selectKnownOfficialAnswerKeySection(examPdfUrl, answerKeyUrl, sections) {
  const knownExam = "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
  const knownKey = "https://conhecimento.fgv.br/sites/default/files/concursos/18.11-gabarito-definitivo_ajustado.pdf";
  if (String(examPdfUrl || "") !== knownExam || String(answerKeyUrl || "") !== knownKey) return null;
  const candidates = (Array.isArray(sections) ? sections : []).filter(section => {
    const role = normalizeAuditAnswerKeyRole(section?.role);
    return role.includes("administracao e governanca")
      && String(section?.bookletNumber || "") === "1"
      && section?.answers instanceof Map
      && section.answers.size > 0;
  });
  return candidates.length === 1 ? candidates[0] : null;
}

export function selectManifestOfficialAnswerKeySection(examPdfUrl, sections) {
  const metadata = getOfficialExamSourceMetadata(examPdfUrl);
  const target = String(metadata?.answer_key_section || "").trim();
  if (!target || !Array.isArray(sections)) return null;

  let targetRole = "";
  let targetBooklet = "";
  let targetShift = "";
  let match = target.match(/^(.+?)\s*-\s*(\d{1,2})\s*-\s*turno\s+([\p{L}]+)$/iu);
  if (match) {
    targetRole = match[1];
    targetBooklet = String(Number(match[2]));
    targetShift = normalizeAuditAnswerKeyRole(match[3]);
  } else {
    match = target.match(/^(.+?)\s*-\s*(?:tipo\s*)?(\d{1,2})$/iu);
    if (!match) return null;
    targetRole = match[1];
    targetBooklet = String(Number(match[2]));
  }

  const normalizedRole = normalizeAuditAnswerKeyRole(targetRole);
  const candidates = sections.filter(section =>
    normalizeAuditAnswerKeyRole(section?.role) === normalizedRole
    && String(Number(section?.bookletNumber)) === targetBooklet
    && (!targetShift || normalizeAuditAnswerKeyRole(section?.shift) === targetShift)
    && section?.answers instanceof Map
    && section.answers.size > 0
    && (!Array.isArray(section.conflicts) || section.conflicts.length === 0)
  );
  return candidates.length === 1 ? candidates[0] : null;
}

export function selectStructuredManifestAnswerKeySection(examPdfUrl, sections) {
  const metadata = getOfficialExamSourceMetadata(examPdfUrl);
  const target = String(metadata?.answer_key_section || "").trim();
  const expectedCount = Number(metadata?.answer_key_expected_count);
  if (!target || !Number.isInteger(expectedCount) || expectedCount < 5 || !Array.isArray(sections)) return null;

  let targetRole = "";
  let targetBooklet = "";
  let targetShift = "";
  let match = target.match(/^(.+?)\s*-\s*(\d{1,2})\s*-\s*turno\s+([\p{L}]+)$/iu);
  if (match) {
    targetRole = match[1];
    targetBooklet = String(Number(match[2]));
    targetShift = normalizeAuditAnswerKeyRole(match[3]);
  } else {
    match = target.match(/^(.+?)\s*-\s*(?:tipo\s*)?(\d{1,2})$/iu);
    if (!match) return null;
    targetRole = match[1];
    targetBooklet = String(Number(match[2]));
  }

  const normalizedRole = normalizeAuditAnswerKeyRole(targetRole);
  const candidates = sections.filter(section =>
    normalizeAuditAnswerKeyRole(section?.role) === normalizedRole
    && String(Number(section?.bookletNumber)) === targetBooklet
    && (!targetShift || normalizeAuditAnswerKeyRole(section?.shift) === targetShift)
    && section?.eligibleForParsing === true
    && Array.isArray(section.mappings)
    && section.mappings.length === expectedCount
    && Number(section.mappingCount) === expectedCount
    && (!Array.isArray(section.duplicateNumbers) || section.duplicateNumbers.length === 0)
    && (!Array.isArray(section.conflictingNumbers) || section.conflictingNumbers.length === 0)
    && (!Array.isArray(section.ambiguityReasons) || section.ambiguityReasons.length === 0)
    && Array.isArray(section.pageNumbers)
    && section.pageNumbers.length > 0
  );
  return candidates.length === 1 ? candidates[0] : null;
}

export function buildStructuredOfficialAnswerMap(section) {
  if (!section || !Array.isArray(section.mappings) || !section.mappings.length) return null;
  const answers = new Map();
  for (const mapping of section.mappings) {
    const number = Number(mapping?.questionNumber);
    const answer = String(mapping?.normalizedAnswer || "").trim().toUpperCase();
    if (!Number.isInteger(number) || number < 1 || number > 300
      || !/^(?:[A-F]|ANULADA)$/u.test(answer) || answers.has(number)) return null;
    answers.set(number, answer);
  }
  return answers.size === Number(section.mappingCount) ? answers : null;
}

export function getKnownOfficialPdfUrl(value) {
  switch (String(value || "")) {
    case "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/b1101.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-tecnologia-da-informacao-administracao-e-governanca-cns011-tipo-1.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-1.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-1.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-2.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-2.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-3.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-3.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns101-delegado-de-policia-cns101-tipo-4.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-1.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-2.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-2.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-3.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-3.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-4.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns201-agente-de-policia-judiciaria-cns201-tipo-4.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-1.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-1.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-2.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-3.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-3.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-4.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/cns301-papiloscopista-policial-cns301-tipo-4.pdf";
    case "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf": return "https://conhecimento.fgv.br/sites/default/files/concursos/analista-de-controle-externo-contas-publicascns101-tipo-1.pdf";
    default: return null;
  }
}

function authHeaders() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error("SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY são necessários para a auditoria somente leitura.");
  }
  validateSupabaseBaseUrl(SUPABASE_URL);
  const headers = { apikey: SERVICE_KEY, Accept: "application/json" };
  if (!SERVICE_KEY.startsWith("sb_secret_")) headers.Authorization = "Bearer " + SERVICE_KEY;
  return headers;
}

export async function fetchAllAuditRows(endpoint, headers, {
  fetchImpl = fetch,
  pageSize = 1000,
  maxRows = MAX_ROWS
} = {}) {
  if (!Number.isInteger(pageSize) || pageSize < 1 || !Number.isInteger(maxRows) || maxRows < 1) {
    throw new Error("Parâmetros de paginação da auditoria inválidos.");
  }
  const rows = [];
  for (let offset = 0; offset < maxRows; offset += pageSize) {
    const limit = Math.min(pageSize, maxRows - offset);
    const pageUrl = new URL(String(endpoint));
    pageUrl.searchParams.set("limit", String(limit));
    pageUrl.searchParams.set("offset", String(offset));
    const response = await fetchImpl(pageUrl.href, {
      method: "GET",
      headers,
      signal: AbortSignal.timeout(60000)
    });
    const body = await response.text();
    if (!response.ok) {
      throw new Error("Supabase REST respondeu HTTP " + response.status + ": " + body.slice(0, 800));
    }
    const pageRows = body ? JSON.parse(body) : [];
    if (!Array.isArray(pageRows)) throw new Error("Resposta inesperada ao paginar tabela da auditoria.");
    rows.push(...pageRows);
    if (pageRows.length < limit) return rows;
  }

  // Probe one extra row so exactly MAX_ROWS cannot silently hide a larger table.
  const probeUrl = new URL(String(endpoint));
  probeUrl.searchParams.set("limit", "1");
  probeUrl.searchParams.set("offset", String(maxRows));
  const probe = await fetchImpl(probeUrl.href, {
    method: "GET",
    headers,
    signal: AbortSignal.timeout(60000)
  });
  const probeBody = await probe.text();
  if (!probe.ok) {
    throw new Error("Supabase REST respondeu HTTP " + probe.status + " ao verificar o limite da auditoria: " + probeBody.slice(0, 800));
  }
  const probeRows = probeBody ? JSON.parse(probeBody) : [];
  if (!Array.isArray(probeRows)) throw new Error("Resposta inesperada ao verificar limite da auditoria.");
  if (probeRows.length) {
    throw new Error("A consulta atingiu o limite de segurança de " + maxRows + " linhas; auditoria interrompida para evitar cobertura parcial.");
  }
  return rows;
}

async function readTable(table) {
  const baseUrl = validateSupabaseBaseUrl(SUPABASE_URL);
  let endpoint;
  let select;
  let order;
  if (table === "study_questions") {
    endpoint = new URL("/rest/v1/study_questions", baseUrl);
    select = TABLE_SELECTS.study_questions;
    order = "id.asc";
  } else if (table === "study_exam_question_imports") {
    endpoint = new URL("/rest/v1/study_exam_question_imports", baseUrl);
    select = TABLE_SELECTS.study_exam_question_imports;
    order = "published_question_id.asc,source_page.asc,source_question_number.asc";
  } else {
    throw new Error("Tabela fora da allowlist de auditoria.");
  }
  endpoint.searchParams.set("select", select);
  endpoint.searchParams.set("order", order);
  return fetchAllAuditRows(endpoint.href, authHeaders());
}

function stripWhitespace(value) {
  return String(value ?? "").normalize("NFC").replace(/\s+/gu, "");
}

export function compareFieldWithOfficialSource(databaseValue, sourceValue) {
  const databaseText = String(databaseValue ?? "");
  const sourceText = String(sourceValue ?? "");
  if (databaseText === sourceText) return { status: "exact_match", changed: false };
  if (stripWhitespace(databaseText) === stripWhitespace(sourceText)) {
    return {
      status: "source_confirmed_whitespace_only",
      changed: true,
      originalText: databaseText,
      suggestedText: sourceText,
      nonWhitespaceContentPreserved: true
    };
  }
  return {
    status: "content_mismatch_manual_review",
    changed: true,
    originalText: databaseText,
    sourceText,
    nonWhitespaceContentPreserved: false
  };
}

export function findLexicalSignals(value, limit = 30) {
  const text = String(value ?? "")
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/\x60[^\x60]*\x60/gu, " ");
  const tokens = text.match(/\p{L}+/gu) || [];
  const findings = [];
  const seen = new Set();
  for (const token of tokens) {
    const normalized = token.normalize("NFC").toLocaleLowerCase("pt-BR");
    if (seen.has(normalized)) continue;
    seen.add(normalized);
    const segmentation = findPortugueseDictionarySegmentation(token);
    if (!segmentation) continue;
    findings.push({ token, suggestedParts: segmentation });
    if (findings.length >= limit) break;
  }
  return findings;
}

function lexicalIssues(question) {
  const fields = [
    { field: "prompt", text: question.prompt },
    { field: "explanation", text: question.explanation },
    ...(Array.isArray(question.options)
      ? question.options.map(option => ({ field: "option", optionId: option?.id, text: option?.text }))
      : [])
  ];
  const signals = [];
  for (const field of fields) {
    const words = findLexicalSignals(field.text);
    const punctuation = hasMissingSpacesAfterPunctuation(field.text);
    if (!words.length && !punctuation) continue;
    signals.push({
      field: field.field,
      ...(field.optionId ? { optionId: String(field.optionId) } : {}),
      concatenatedCandidates: words,
      missingSpaceAfterPunctuation: punctuation
    });
  }
  return signals;
}

function getQuestionFields(question, sourceQuestion) {
  const fields = [{
    field: "prompt",
    originalText: String(question.prompt ?? ""),
    sourceText: String(sourceQuestion.prompt ?? "")
  }];
  const databaseOptions = Array.isArray(question.options) ? question.options : [];
  const sourceOptions = Array.isArray(sourceQuestion.options) ? sourceQuestion.options : [];
  const sourceById = new Map(sourceOptions.map(option => [String(option.id || "").toLowerCase(), option]));
  for (const option of databaseOptions) {
    const optionId = String(option?.id || "").toLowerCase();
    const sourceOption = sourceById.get(optionId);
    if (!sourceOption) {
      fields.push({
        field: "option",
        optionId,
        status: "source_option_missing",
        originalText: String(option?.text ?? "")
      });
      continue;
    }
    fields.push({
      field: "option",
      optionId,
      originalText: String(option?.text ?? ""),
      sourceText: String(sourceOption.text ?? "")
    });
  }
  for (const sourceOption of sourceOptions) {
    const optionId = String(sourceOption?.id || "").toLowerCase();
    if (!databaseOptions.some(option => String(option?.id || "").toLowerCase() === optionId)) {
      fields.push({
        field: "option",
        optionId,
        status: "database_option_missing",
        sourceText: String(sourceOption?.text ?? "")
      });
    }
  }
  return fields;
}

function buildQuestionFinding(question, importRow, sourceQuestion, sourceInfo) {
  const fieldFindings = [];
  for (const field of getQuestionFields(question, sourceQuestion)) {
    if (field.status) {
      fieldFindings.push(field);
      continue;
    }
    const comparison = compareFieldWithOfficialSource(field.originalText, field.sourceText);
    if (comparison.status === "exact_match") continue;
    fieldFindings.push({
      field: field.field,
      ...(field.optionId ? { optionId: field.optionId } : {}),
      ...comparison
    });
  }
  const lexical = lexicalIssues(question);
  if (!fieldFindings.length && !lexical.length) return null;

  const confirmedCount = fieldFindings.filter(item => item.status === "source_confirmed_whitespace_only").length;
  const mismatchCount = fieldFindings.filter(item => item.status === "content_mismatch_manual_review").length;
  const structuralMismatch = fieldFindings.some(item => /missing/.test(item.status || ""));
  let status = "lexical_flag_only_source_text_matches";
  const explanationNeedsReview = lexical.some(item => item.field === "explanation");
  if (confirmedCount && !mismatchCount && !structuralMismatch && !explanationNeedsReview) status = "source_confirmed_whitespace_only";
  else if (mismatchCount || structuralMismatch || explanationNeedsReview) status = "manual_review_content_mismatch";
  else if (fieldFindings.length) status = "source_structure_mismatch";

  return {
    questionId: question.id,
    published: Boolean(question.published),
    origin: question.origin || null,
    reviewStatus: question.review_status || null,
    board: importRow.board || question.board || "",
    examName: importRow.exam_name || question.exam_name || "",
    examYear: Number(importRow.exam_year || question.exam_year) || null,
    sourcePdfUrl: sourceInfo.url,
    sourceDocumentSha256: sourceInfo.sha256,
    sourcePage: Number(importRow.source_page),
    sourceQuestionNumber: Number(importRow.source_question_number),
    importStatus: importRow.status || null,
    status,
    confirmedWhitespaceFieldCount: confirmedCount,
    contentMismatchFieldCount: mismatchCount,
    fieldFindings,
    lexicalSignals: lexical
  };
}

function groupDocuments(importRows) {
  const documents = new Map();
  for (const row of importRows) {
    const hash = String(row.source_document_sha256 || "").toLowerCase();
    if (!/^[0-9a-f]{64}$/u.test(hash)) continue;
    const current = documents.get(hash) || {
      hash,
      urls: new Set(),
      board: row.board || "",
      examName: row.exam_name || "",
      year: row.exam_year || null,
      rows: []
    };
    if (row.exam_pdf_url) current.urls.add(String(row.exam_pdf_url));
    current.rows.push(row);
    documents.set(hash, current);
  }
  return [...documents.values()];
}

export function buildFallbackSourceRows(questions, importRows) {
  const importedQuestionIds = new Set((Array.isArray(importRows) ? importRows : [])
    .map(row => String(row?.published_question_id ?? ""))
    .filter(Boolean));
  const rows = [];
  for (const question of Array.isArray(questions) ? questions : []) {
    const id = String(question?.id ?? "");
    const sourceUrl = String(question?.source_url ?? "").trim();
    const sourceHash = String(question?.source_document_sha256 ?? "").toLowerCase();
    const page = Number(question?.source_page);
    const questionNumber = Number(question?.source_question_number);
    if (!id || importedQuestionIds.has(id)
      || !sourceUrl
      || !/^[0-9a-f]{64}$/u.test(sourceHash)
      || !Number.isInteger(page) || page < 1
      || !Number.isInteger(questionNumber) || questionNumber < 1) continue;
    rows.push({
      published_question_id: question.id,
      board: question.board || "",
      exam_name: question.exam_name || "",
      exam_year: question.exam_year || null,
      source_url: sourceUrl,
      exam_pdf_url: sourceUrl,
      source_document_sha256: sourceHash,
      source_page: page,
      source_question_number: questionNumber,
      status: "source_metadata_fallback"
    });
  }
  return rows;
}

function makeQuestionKey(page, number) {
  return String(Number(page)) + ":" + String(Number(number));
}

export function findMissingSourceQuestions(parsedQuestions, sourceRows, questionById = null) {
  const registered = new Set((Array.isArray(sourceRows) ? sourceRows : [])
    .filter(row => {
      const questionId = String(row?.published_question_id ?? "");
      return (!questionById || (questionId && questionById.has(questionId)))
        && Number.isInteger(Number(row?.source_page)) && Number(row?.source_page) > 0
        && Number.isInteger(Number(row?.source_question_number)) && Number(row?.source_question_number) > 0;
    })
    .map(row => makeQuestionKey(row.source_page, row.source_question_number)));
  return (Array.isArray(parsedQuestions) ? parsedQuestions : [])
    .filter(question => Number.isInteger(Number(question?.source_page)) && Number(question?.source_page) > 0
      && Number.isInteger(Number(question?.source_question_number)) && Number(question?.source_question_number) > 0
      && !registered.has(makeQuestionKey(question.source_page, question.source_question_number)))
    .map(question => ({
      sourcePage: Number(question.source_page),
      sourceQuestionNumber: Number(question.source_question_number)
    }));
}

export function classifyMissingSourceQuestions(parsedQuestions, sourceRows, questionById = null, definitiveAnswerMap = null) {
  const missing = findMissingSourceQuestions(parsedQuestions, sourceRows, questionById);
  const answerMap = definitiveAnswerMap instanceof Map ? definitiveAnswerMap : null;
  const parsedNumbers = new Set((Array.isArray(parsedQuestions) ? parsedQuestions : [])
    .map(question => Number(question?.source_question_number))
    .filter(number => Number.isInteger(number) && number > 0));
  const officiallyAnnulledMissingFromDatabase = answerMap
    ? missing.filter(item => answerMap.get(item.sourceQuestionNumber) === "ANULADA")
    : [];
  const missingSourceQuestions = missing.filter(item =>
    !answerMap || answerMap.get(item.sourceQuestionNumber) !== "ANULADA"
  );
  const annulledSourceQuestionsNotParsed = answerMap
    ? [...answerMap.entries()]
      .filter(([number, answer]) => answer === "ANULADA"
        && Number.isInteger(Number(number)) && Number(number) > 0
        && !parsedNumbers.has(Number(number)))
      .map(([number]) => ({ sourceQuestionNumber: Number(number) }))
      .sort((a, b) => a.sourceQuestionNumber - b.sourceQuestionNumber)
    : [];
  return {
    missingSourceQuestions,
    officiallyAnnulledMissingFromDatabase,
    annulledSourceQuestionsNotParsed
  };
}

async function writePrivatePdf(bytes, directory, fileName = "official-source.pdf") {
  if (!Buffer.isBuffer(bytes) || bytes.length < 8 || bytes.length > MAX_PDF_BYTES
    || bytes.subarray(0, 5).toString("ascii") !== "%PDF-") {
    throw new Error("PDF oficial não passou pela validação de tamanho e assinatura.");
  }
  const target = path.join(directory, fileName);
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL
    | (fsConstants.O_NOFOLLOW || 0);
  const handle = await open(target, flags, 0o600);
  try {
    await handle.writeFile(bytes);
    await handle.sync();
  } finally {
    await handle.close();
  }
  return target;
}

async function auditOfficialDocument(document, questionById) {
  const report = {
    sha256: document.hash,
    board: document.board,
    examName: document.examName,
    examYear: document.year,
    importedRows: document.rows.length,
    status: "pending",
    sourceUrl: null,
    pdfPages: 0,
    parsedQuestions: 0,
    sourceMatchedQuestions: 0,
    questionsLocatedInSource: 0,
    sourceQuestionsMissingFromDatabase: 0,
    missingSourceQuestions: [],
    officiallyAnnulledQuestions: [],
    annulledSourceQuestionsNotParsed: [],
    officialAnswerKey: { status: "not_configured", url: null, sha256: null, selectedRole: null, bookletNumber: null },
    locationCoverageRatio: 0,
    verifiedForCoverage: false,
    suggestions: 0,
    manualReviews: 0,
    error: null
  };
  const storedUrls = [...document.urls];
  const officialUrl = storedUrls.length === 1 ? getKnownOfficialPdfUrl(storedUrls[0]) : null;
  if (!officialUrl) {
    report.status = storedUrls.length === 1 ? "source_url_not_in_audit_allowlist" : "source_url_ambiguous";
    report.error = "A origem não pertence à lista fechada de PDFs oficiais auditáveis.";
    report.manualReviews = document.rows.length;
    return { report, findings: [] };
  }

  let temporaryDirectory = null;
  try {
    const resource = await fetchOfficialResource(officialUrl, { maxBytes: MAX_PDF_BYTES, attempts: 3 });
    report.sourceUrl = resource.url;
    if (!resource.isPdf) throw new Error("A URL oficial não retornou um PDF válido.");
    const actualHash = sha256(resource.bytes);
    if (actualHash !== document.hash) {
      report.status = "source_hash_mismatch";
      report.error = "O SHA-256 do PDF atual difere do documento originalmente importado.";
      report.manualReviews = document.rows.length;
      return { report, findings: [] };
    }

    temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), "editalradar-text-quality-"));
    const pdfPath = await writePrivatePdf(resource.bytes, temporaryDirectory);
    const extraction = await extractPdfPages(pdfPath, "multiple_choice", {
      splitColumns: true,
      allowNumberedMultipleChoice: true,
      allowBareOptions: false
    });
    report.pdfPages = extraction.pageCount;
    const parsed = parseExamPages(extraction.pages, actualHash, {
      questionFormat: "multiple_choice",
      allowNumberedMultipleChoice: true,
      allowBareOptions: false,
      // O inventário oficial define o intervalo válido (ex.: PCPR = 1–100).
      // Evita contar cabeçalhos/artefatos OCR como questões, sem descartá-los
      // silenciosamente: parseExamPages registra o candidato rejeitado no diagnóstico.
      maxQuestionNumber: getOfficialQuestionNumberLimit(officialUrl)
    });
    report.parsedQuestions = parsed.length;

    let definitiveAnswerMap = null;
    const answerKeyUrl = getKnownOfficialAnswerKeyUrl(officialUrl);
    if (answerKeyUrl) {
      report.officialAnswerKey = { status: "pending", url: answerKeyUrl, sha256: null, selectedRole: null, bookletNumber: null };
      try {
        const answerKeyResource = await fetchOfficialResource(answerKeyUrl, { maxBytes: MAX_PDF_BYTES, attempts: 3 });
        if (!answerKeyResource.isPdf) throw new Error("O gabarito oficial não retornou um PDF válido.");
        const answerKeyHash = sha256(answerKeyResource.bytes);
        const answerKeyDirectory = path.join(temporaryDirectory, "answer-key");
        await mkdir(answerKeyDirectory, { recursive: true });
        const answerKeyPath = await writePrivatePdf(answerKeyResource.bytes, answerKeyDirectory, "definitive-answer-key.pdf");
        const answerKeyExtraction = await extractPdfPages(answerKeyPath, "multiple_choice", {
          splitColumns: true,
          allowNumberedMultipleChoice: true,
          allowBareOptions: false
        });
        const answerKeyText = (answerKeyExtraction.pages || []).map(page => String(page.text || "")).join("\n");
        if (!isDefinitiveAnswerKey(answerKeyUrl, answerKeyText, document.examName)) {
          throw new Error("O conteúdo e o rótulo não confirmaram o caráter definitivo do gabarito.");
        }
        const sections = parseOfficialAnswerKeyVariants(answerKeyText, "multiple_choice");
        let structuredDiagnostic = null;
        let structuredSection = null;
        const sourceMetadata = getOfficialExamSourceMetadata(officialUrl);
        if (Number(sourceMetadata?.answer_key_expected_count) >= 5) {
          try {
            const structuredOutputPath = path.join(answerKeyDirectory, "structured-answer-key.json");
            execFileSync("python3", [
              new URL("./structured_answer_key_extractor.py", import.meta.url).pathname,
              "--pdf", answerKeyPath,
              "--output", structuredOutputPath,
              "--question-format", "multiple_choice"
            ], { encoding: "utf8", timeout: 180000, maxBuffer: 8 * 1024 * 1024 });
            const structuredExtraction = JSON.parse(readFileSync(structuredOutputPath, "utf8"));
            if (structuredExtraction?.source?.sha256 !== answerKeyHash) {
              throw new Error("SHA-256 do extrator tabular diverge do PDF oficial baixado.");
            }
            structuredSection = selectStructuredManifestAnswerKeySection(officialUrl, structuredExtraction.sections);
            structuredDiagnostic = {
              extractor: structuredExtraction.extractor,
              nativeTextPages: structuredExtraction.diagnostics?.nativeTextPages ?? 0,
              tablesFound: structuredExtraction.diagnostics?.tablesFound ?? 0,
              sectionsFound: structuredExtraction.diagnostics?.sectionsFound ?? 0,
              mappableAnswers: structuredExtraction.diagnostics?.mappableAnswers ?? 0,
              selectedSection: structuredSection ? {
                role: structuredSection.role,
                bookletNumber: structuredSection.bookletNumber,
                shift: structuredSection.shift || "",
                mappingCount: structuredSection.mappingCount,
                pageNumbers: structuredSection.pageNumbers,
                tableIds: structuredSection.tableIds
              } : null
            };
          } catch (structuredError) {
            structuredDiagnostic = { error: String(structuredError?.message || structuredError).slice(0, 1000) };
          }
        }
        let selectedSection = null;
        if (structuredSection) {
          const structuredAnswers = buildStructuredOfficialAnswerMap(structuredSection);
          if (structuredAnswers) {
            selectedSection = {
              role: structuredSection.role,
              bookletNumber: structuredSection.bookletNumber,
              shift: structuredSection.shift,
              answers: structuredAnswers,
              parsedCount: structuredAnswers.size,
              conflicts: [],
              extractionMethod: "pdfplumber-camelot-native-table-v1"
            };
          }
        }
        if (!selectedSection) {
          selectedSection = sourceMetadata
            ? selectManifestOfficialAnswerKeySection(officialUrl, sections)
            : selectAnswerKeySection(
              { label: String(document.examName || "") + " Tipo 1", url: officialUrl },
              { role_name: document.examName || "" },
              sections
            ) || selectKnownOfficialAnswerKeySection(officialUrl, answerKeyUrl, sections);
        }
        if (!selectedSection || !(selectedSection.answers instanceof Map) || selectedSection.answers.size === 0) {
          const sectionSummary = sections.slice(0, 12).map(section => ({
            role: String(section.role || "").slice(0, 120),
            bookletNumber: section.bookletNumber,
            shift: section.shift || "",
            parsedCount: section.parsedCount,
            sampleLines: (section.sampleLines || []).slice(0, 8)
          }));
          throw new Error("Não foi possível associar uma única seção do gabarito ao cargo e Tipo 1. Diagnóstico OCR por seção: "
            + JSON.stringify({ sections: sectionSummary, structuredDiagnostic }).slice(0, 4200));
        }
        definitiveAnswerMap = selectedSection.answers;
        report.officialAnswerKey = {
          status: "matched_definitive",
          url: answerKeyResource.url,
          sha256: answerKeyHash,
          selectedRole: selectedSection.role,
          bookletNumber: selectedSection.bookletNumber,
          parsedAnswers: selectedSection.parsedCount,
          extractionMethod: selectedSection.extractionMethod || "text-line-parser",
          ...(structuredDiagnostic ? { structuredDiagnostic } : {})
        };
      } catch (answerKeyError) {
        report.officialAnswerKey = {
          status: "unmatched_or_unavailable",
          url: answerKeyUrl,
          sha256: null,
          selectedRole: null,
          bookletNumber: null,
          error: String(answerKeyError?.message || answerKeyError).slice(0, 3600)
        };
      }
    }

    const parsedByKey = new Map();
    const duplicateKeys = new Set();
    for (const sourceQuestion of parsed) {
      const key = makeQuestionKey(sourceQuestion.source_page, sourceQuestion.source_question_number);
      if (parsedByKey.has(key)) duplicateKeys.add(key);
      else parsedByKey.set(key, sourceQuestion);
    }

    const classifiedMissing = classifyMissingSourceQuestions(
      parsed,
      document.rows,
      questionById,
      definitiveAnswerMap
    );
    const missingSourceQuestions = classifiedMissing.missingSourceQuestions;
    report.sourceQuestionsMissingFromDatabase = missingSourceQuestions.length;
    report.missingSourceQuestions = missingSourceQuestions;
    report.officiallyAnnulledQuestions = classifiedMissing.officiallyAnnulledMissingFromDatabase;
    report.annulledSourceQuestionsNotParsed = classifiedMissing.annulledSourceQuestionsNotParsed;

    const findings = missingSourceQuestions.map(item => ({
      questionId: null,
      published: false,
      board: document.board || "",
      examName: document.examName || "",
      examYear: Number(document.year) || null,
      sourcePdfUrl: resource.url,
      sourceDocumentSha256: actualHash,
      sourcePage: item.sourcePage,
      sourceQuestionNumber: item.sourceQuestionNumber,
      status: "manual_review_source_question_missing_from_database",
      fieldFindings: [],
      lexicalSignals: []
    }));
    for (const item of classifiedMissing.officiallyAnnulledMissingFromDatabase) {
      findings.push({
        questionId: null,
        published: false,
        board: document.board || "",
        examName: document.examName || "",
        examYear: Number(document.year) || null,
        sourcePdfUrl: resource.url,
        sourceDocumentSha256: actualHash,
        sourcePage: item.sourcePage,
        sourceQuestionNumber: item.sourceQuestionNumber,
        status: "officially_annulled_question_not_imported",
        answerKeyUrl: report.officialAnswerKey.url,
        answerKeySha256: report.officialAnswerKey.sha256,
        fieldFindings: [],
        lexicalSignals: []
      });
    }
    for (const item of classifiedMissing.annulledSourceQuestionsNotParsed) {
      report.manualReviews += 1;
      findings.push({
        questionId: null,
        published: false,
        board: document.board || "",
        examName: document.examName || "",
        examYear: Number(document.year) || null,
        sourcePdfUrl: resource.url,
        sourceDocumentSha256: actualHash,
        sourceQuestionNumber: item.sourceQuestionNumber,
        status: "manual_review_officially_annulled_question_missing_from_source_pdf",
        answerKeyUrl: report.officialAnswerKey.url,
        answerKeySha256: report.officialAnswerKey.sha256,
        fieldFindings: [],
        lexicalSignals: []
      });
    }
    report.status = parsed.length > 0 ? "parsed" : "parsed_no_questions";
    for (const row of document.rows) {
      const question = questionById.get(String(row.published_question_id));
      if (!question) {
        report.manualReviews += 1;
        findings.push({
          questionId: row.published_question_id ?? null,
          examName: row.exam_name || "",
          sourcePdfUrl: resource.url,
          sourceDocumentSha256: actualHash,
          sourcePage: Number(row.source_page),
          sourceQuestionNumber: Number(row.source_question_number),
          status: "manual_review_import_without_database_question",
          fieldFindings: [],
          lexicalSignals: []
        });
        continue;
      }
      const key = makeQuestionKey(row.source_page, row.source_question_number);
      if (duplicateKeys.has(key)) {
        findings.push({
          questionId: question.id,
          published: Boolean(question.published),
          examName: row.exam_name || "",
          sourcePdfUrl: resource.url,
          sourceDocumentSha256: actualHash,
          sourcePage: Number(row.source_page),
          sourceQuestionNumber: Number(row.source_question_number),
          status: "manual_review_duplicate_source_question",
          fieldFindings: [],
          lexicalSignals: lexicalIssues(question)
        });
        report.manualReviews += 1;
        continue;
      }
      const sourceQuestion = parsedByKey.get(key);
      if (!sourceQuestion) {
        findings.push({
          questionId: question.id,
          published: Boolean(question.published),
          examName: row.exam_name || "",
          sourcePdfUrl: resource.url,
          sourceDocumentSha256: actualHash,
          sourcePage: Number(row.source_page),
          sourceQuestionNumber: Number(row.source_question_number),
          status: "manual_review_question_not_parsed_from_source",
          fieldFindings: [],
          lexicalSignals: lexicalIssues(question)
        });
        report.manualReviews += 1;
        continue;
      }

      report.sourceMatchedQuestions += 1;
      report.questionsLocatedInSource += 1;
      const finding = buildQuestionFinding(question, row, sourceQuestion, {
        url: resource.url,
        sha256: actualHash
      });
      if (!finding) continue;
      if (finding.status === "source_confirmed_whitespace_only") report.suggestions += finding.confirmedWhitespaceFieldCount;
      else report.manualReviews += 1;
      findings.push(finding);
    }
    report.locationCoverageRatio = document.rows.length
      ? report.questionsLocatedInSource / document.rows.length : 0;
    report.verifiedForCoverage = report.parsedQuestions > 0
      && report.questionsLocatedInSource === document.rows.length
      && report.sourceQuestionsMissingFromDatabase === 0
      && report.annulledSourceQuestionsNotParsed.length === 0;
    report.status = report.verifiedForCoverage ? "completed" : "completed_low_coverage";
    return { report, findings };
  } catch (error) {
    report.status = "failed";
    report.error = String(error?.message || error).slice(0, 1200);
    report.manualReviews = document.rows.length;
    return { report, findings: [] };
  } finally {
    if (temporaryDirectory) await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function fetchOfficialQuestionData() {
  const [questions, imports] = await Promise.all([
    readTable("study_questions"),
    readTable("study_exam_question_imports")
  ]);
  const questionById = new Map(questions.map(question => [String(question.id), question]));
  return { questions, questionById, imports, groupedImports: groupDocuments(imports) };
}

async function mapWithConcurrency(items, concurrency, mapper) {
  if (!Array.isArray(items) || !Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error("Parâmetros de concorrência da auditoria inválidos.");
  }
  const results = new Array(items.length);
  let nextIndex = 0;
  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  }));
  return results;
}

export async function auditQuestionRecords(questions, importRows, { auditDocument = auditOfficialDocument } = {}) {
  const questionById = new Map(questions.map(question => [String(question.id), question]));
  const fallbackRows = buildFallbackSourceRows(questions, importRows);
  const sourceRows = [...importRows, ...fallbackRows];
  const documents = groupDocuments(sourceRows);
  if (documents.length > MAX_SOURCE_DOCUMENTS) {
    throw new Error("Quantidade de PDFs (" + documents.length + ") acima do limite de " + MAX_SOURCE_DOCUMENTS + ".");
  }

  const documentReports = [];
  const allFindings = [];
  let sourceMatchedQuestions = 0;
  let confirmedWhitespaceFields = 0;
  let manualReviewQuestions = 0;
  const manualReviewReportedQuestionIds = new Set();
  const whitespaceQuestionIds = new Set();
  // PDFs são pesados (renderização + OCR + extração tabular). Dois workers
  // reduzem o tempo total sem abrir dezenas de imagens/processos simultaneamente.
  // mapWithConcurrency mantém os resultados na ordem original dos documentos.
  const auditedDocuments = await mapWithConcurrency(
    documents,
    2,
    document => auditDocument(document, questionById)
  );
  for (let index = 0; index < documents.length; index += 1) {
    const document = documents[index];
    const audited = auditedDocuments[index];
    documentReports.push(audited.report);
    sourceMatchedQuestions += Number(audited.report.sourceMatchedQuestions) || 0;
    manualReviewQuestions += Number(audited.report.manualReviews) || 0;
    if (!audited.report.verifiedForCoverage && Number(audited.report.manualReviews) > 0) {
      for (const row of document.rows) {
        const id = String(row.published_question_id ?? "");
        if (id && questionById.has(id)) manualReviewReportedQuestionIds.add(id);
      }
    }
    for (const finding of audited.findings || []) {
      if (finding.questionId !== null && finding.questionId !== undefined
        && finding.status !== "source_confirmed_whitespace_only") {
        manualReviewReportedQuestionIds.add(String(finding.questionId));
      }
      confirmedWhitespaceFields += Number(finding.confirmedWhitespaceFieldCount) || 0;
      const id = String(finding.questionId ?? "");
      if (id && (finding.status === "source_confirmed_whitespace_only"
        || Number(finding.confirmedWhitespaceFieldCount) > 0)) whitespaceQuestionIds.add(id);
    }
    allFindings.push(...(audited.findings || []));
  }

  const importedIds = new Set(importRows
    .map(row => String(row.published_question_id ?? ""))
    .filter(id => id && questionById.has(id)));
  const linkedSourceIds = new Set(sourceRows
    .map(row => String(row.published_question_id ?? ""))
    .filter(id => id && questionById.has(id)));
  const verifiedHashes = new Set(documentReports.filter(item => item.verifiedForCoverage).map(item => item.sha256));
  const auditableSourceIds = new Set(documents.filter(document => verifiedHashes.has(document.hash)).flatMap(document =>
    document.rows.map(row => String(row.published_question_id ?? ""))
      .filter(id => id && questionById.has(id))
  ));
  let questionsWithoutOfficialPdf = 0;
  let questionsWithUnverifiedPdfSource = 0;
  for (const question of questions) {
    if (auditableSourceIds.has(String(question.id))) continue;
    const id = String(question.id);
    const linkedToSource = linkedSourceIds.has(id);
    const hasSourceMetadata = Boolean(
      String(question.source_url || "").trim()
      || String(question.source_document_sha256 || "").trim()
      || question.source_page !== null && question.source_page !== undefined
      || question.source_question_number !== null && question.source_question_number !== undefined
    );
    if (hasSourceMetadata) questionsWithUnverifiedPdfSource += 1;
    else questionsWithoutOfficialPdf += 1;
    const lexical = lexicalIssues(question);
    if (!lexical.length && !linkedToSource && !hasSourceMetadata) continue;
    allFindings.push({
      questionId: question.id,
      published: Boolean(question.published),
      origin: question.origin || null,
      reviewStatus: question.review_status || null,
      board: question.board || "",
      examName: question.exam_name || "",
      examYear: Number(question.exam_year) || null,
      sourcePdfUrl: question.source_url || null,
      sourceDocumentSha256: question.source_document_sha256 || null,
      sourcePage: question.source_page ?? null,
      sourceQuestionNumber: question.source_question_number ?? null,
      status: (linkedToSource || hasSourceMetadata)
        ? "source_link_not_auditable_manual_review"
        : "no_official_pdf_source_manual_review",
      confirmedWhitespaceFieldCount: 0,
      contentMismatchFieldCount: 0,
      fieldFindings: [],
      lexicalSignals: lexical
    });
    if (!manualReviewReportedQuestionIds.has(id)) manualReviewQuestions += 1;
  }

  return {
    schemaVersion: 2,
    mode: "read_only_source_comparison",
    generatedAt: new Date().toISOString(),
    summary: {
      totalQuestions: questions.length,
      importedQuestions: importedIds.size,
      sourceMetadataFallbackQuestions: fallbackRows.length,
      sourceDocuments: documents.length,
      verifiedDocuments: documentReports.filter(item => item.verifiedForCoverage).length,
      failedDocuments: documentReports.filter(item => !item.verifiedForCoverage).length,
      documentsWithLowCoverage: documentReports.filter(item => item.status === "completed_low_coverage").length,
      questionsLocatedInSource: documentReports.reduce((sum, item) => sum + (Number(item.questionsLocatedInSource) || 0), 0),
      sourceQuestionsMissingFromDatabase: documentReports.reduce((sum, item) => sum + (Number(item.sourceQuestionsMissingFromDatabase) || 0), 0),
      officiallyAnnulledQuestions: documentReports.reduce((sum, item) => sum + (Array.isArray(item.officiallyAnnulledQuestions) ? item.officiallyAnnulledQuestions.length : 0), 0),
      annulledSourceQuestionsNotParsed: documentReports.reduce((sum, item) => sum + (Array.isArray(item.annulledSourceQuestionsNotParsed) ? item.annulledSourceQuestionsNotParsed.length : 0), 0),
      sourceMatchedQuestions,
      confirmedWhitespaceFields,
      questionsWithConfirmedWhitespace: whitespaceQuestionIds.size,
      manualReviewQuestions,
      questionsWithoutOfficialPdf,
      questionsWithUnverifiedPdfSource
    },
    documents: documentReports,
    findings: allFindings
  };
}

function markdownReport(report) {
  const lines = [
    "# Auditoria retroativa de qualidade textual",
    "",
    "Modo: **somente leitura**. Nenhuma questão foi alterada ou publicada.",
    "",
    "| Prova / documento | Itens vinculados | Extraídos do PDF | Correspondências | Questões ausentes no banco | Campos com espaços confirmados | Revisão humana | Estado |",
    "|---|---:|---:|---:|---:|---:|---:|---|"
  ];
  for (const document of report.documents) {
    lines.push(
      "| " + String(document.examName || document.sourceUrl || "Documento").replace(/\|/gu, "\\|")
      + " | " + document.importedRows
      + " | " + document.parsedQuestions
      + " | " + document.sourceMatchedQuestions
      + " | " + (Number(document.sourceQuestionsMissingFromDatabase) || 0)
      + " | " + document.suggestions
      + " | " + document.manualReviews
      + " | " + document.status + " |"
    );
  }
  lines.push(
    "",
    "## Resumo",
    "",
    "- Questões no banco: " + report.summary.totalQuestions,
    "- Questões importadas com vínculo de PDF: " + report.summary.importedQuestions,
    "- Questões auditadas usando metadados de origem alternativos: " + report.summary.sourceMetadataFallbackQuestions,
    "- Documentos oficiais verificados: " + report.summary.verifiedDocuments + "/" + report.summary.sourceDocuments,
    "- Questões correspondidas ao PDF original: " + report.summary.sourceMatchedQuestions,
    "- Questões válidas presentes no PDF, mas ausentes do banco: " + report.summary.sourceQuestionsMissingFromDatabase,
    "- Questões oficialmente anuladas reconhecidas no gabarito definitivo: " + report.summary.officiallyAnnulledQuestions,
    "- Questões anuladas não encontradas na extração do caderno: " + report.summary.annulledSourceQuestionsNotParsed,
    "- Campos com diferença exclusivamente de espaços, confirmada pelo PDF: " + report.summary.confirmedWhitespaceFields,
    "- Questões com propostas de correção baseadas no PDF: " + report.summary.questionsWithConfirmedWhitespace,
    "- Questões para revisão humana: " + report.summary.manualReviewQuestions,
    "- Questões sem PDF oficial associado: " + report.summary.questionsWithoutOfficialPdf,
    "- Questões com fonte declarada, mas sem verificação completa: " + report.summary.questionsWithUnverifiedPdfSource,
    "",
    "As sugestões são propostas para revisão. O script não grava alterações no banco de dados."
  );
  return lines.join("\n") + "\n";
}

async function main() {
  if (process.argv.slice(2).some(argument => argument === "--help" || argument === "-h")) {
    console.log("Uso: node scripts/audit-question-bank-text-quality.mjs");
    return;
  }
  const { questions, imports } = await fetchOfficialQuestionData();
  const report = await auditQuestionRecords(questions, imports);
  const outputPath = path.resolve(AUDIT_OUTPUT_JSON);
  await mkdir(path.dirname(outputPath), { recursive: true });
  await writeFile(outputPath, JSON.stringify(report, null, 2) + "\n", "utf8");
  await writeFile(outputPath.replace(/\.json$/u, ".md"), markdownReport(report), "utf8");
  process.stdout.write(markdownReport(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    console.error(error?.stack || error);
    process.exitCode = 1;
  });
}
