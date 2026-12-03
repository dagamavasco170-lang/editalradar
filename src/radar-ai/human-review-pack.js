import { createHash } from "node:crypto";
import { hashSourceSnapshot } from "./source-snapshot.js";

const REQUIRED_SOURCE_FIELDS = [
  "id", "published_question_id", "board", "exam_name", "exam_year",
  "discipline", "source_url", "exam_pdf_url", "gabarito_source_url",
  "source_document_sha256", "gabarito_document_sha256", "source_page", "source_question_number",
  "prompt", "options", "suggested_answer", "rights_basis",
  "official_release_verified", "rights_review_status", "status",
];

function hasText(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function validHttps(value) {
  return hasText(value) && /^https:\/\//i.test(value);
}

function hasValidOptionsAndAnswer(row) {
  if (!Array.isArray(row.options) || row.options.length < 2 || row.options.length > 6) return false;
  const ids = row.options.map(option => String(option?.id ?? "").trim().toLowerCase());
  if (ids.some(id => !id) || new Set(ids).size !== ids.length) return false;
  const answer = String(row.suggested_answer ?? "").trim().toLowerCase();
  return /^[a-f]$/.test(answer) && ids.filter(id => id === answer).length === 1
    && row.options.every(option => hasText(option?.text));
}

function isEligible(row) {
  return REQUIRED_SOURCE_FIELDS.every(field => row?.[field] !== undefined && row?.[field] !== null)
    && row.status === "published"
    && row.rights_review_status === "accepted"
    && row.rights_basis === "official_publication"
    && row.official_release_verified === true
    && Number.isInteger(row.published_question_id)
    && Number.isInteger(row.exam_year)
    && Number.isInteger(row.source_page) && row.source_page > 0
    && Number.isInteger(row.source_question_number) && row.source_question_number > 0
    && /^[a-f0-9]{64}$/i.test(row.source_document_sha256)
    && /^[a-f0-9]{64}$/i.test(row.gabarito_document_sha256)
    && validHttps(row.source_url)
    && validHttps(row.exam_pdf_url)
    && validHttps(row.gabarito_source_url)
    && hasText(row.board) && hasText(row.exam_name) && hasText(row.discipline)
    && hasText(row.prompt) && row.prompt.trim().length >= 20
    && hasValidOptionsAndAnswer(row);
}

function stableRank(seed, row) {
  return createHash("sha256").update(`${seed}:${row.id}:${row.source_document_sha256}:${row.source_question_number}`).digest("hex");
}

/** Selects a reproducible, exam-balanced holdout sample without mutating source text. */
export function selectHumanReviewCandidates(rows, usedQuestionIds = [], {
  limit = 30,
  seed = "radar-ai-human-review-v1",
} = {}) {
  if (!Array.isArray(rows) || !Array.isArray(usedQuestionIds)) {
    throw new TypeError("Rows and usedQuestionIds must be arrays.");
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw new RangeError("limit must be an integer between 1 and 100.");
  }
  if (!hasText(seed)) throw new TypeError("seed must be a non-empty string.");

  const used = new Set(usedQuestionIds.map(Number));
  const seen = new Set();
  const groups = new Map();
  for (const row of rows) {
    if (!isEligible(row) || used.has(Number(row.published_question_id))) continue;
    const identity = `${row.source_document_sha256}:${row.source_page}:${row.source_question_number}`;
    if (seen.has(identity)) continue;
    seen.add(identity);
    const key = `${row.board} | ${row.exam_name} | ${row.exam_year}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const orderedGroups = [...groups.entries()]
    .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
    .map(([key, group]) => ({
      key,
      rows: group.sort((a, b) => stableRank(seed, a).localeCompare(stableRank(seed, b))),
      cursor: 0,
    }));

  const selected = [];
  while (selected.length < limit) {
    let progressed = false;
    for (const group of orderedGroups) {
      if (selected.length >= limit) break;
      if (group.cursor >= group.rows.length) continue;
      selected.push(group.rows[group.cursor++]);
      progressed = true;
    }
    if (!progressed) break;
  }
  return selected;
}

export function buildHumanReviewPack(rows, usedQuestionIds = [], options = {}) {
  const seed = options.seed ?? "radar-ai-human-review-v1";
  const limit = options.limit ?? 30;
  const selected = selectHumanReviewCandidates(rows, usedQuestionIds, { seed, limit });
  const cases = selected.map(row => {
    const source = {
      officialPdf: true,
      url: row.exam_pdf_url,
      portalUrl: row.source_url,
      answerKeyUrl: row.gabarito_source_url,
      answerKeySha256: row.gabarito_document_sha256 || null,
      documentSha256: row.source_document_sha256.toLowerCase(),
      page: row.source_page,
      questionNumber: row.source_question_number,
      pageImagePath: row.source_page_image_path || null,
      rightsBasis: row.rights_basis,
      rightsReviewStatus: row.rights_review_status,
      officialReleaseVerified: row.official_release_verified,
    };
    const question = {
      prompt: row.prompt,
      options: row.options.map(option => ({ id: option.id, text: option.text })),
    };
    const sourceSnapshot = { source, question };
    return {
    id: `official-exam-${row.source_document_sha256.slice(0, 12)}-${row.source_page}-${row.source_question_number}`,
    split: "test",
    metadata: {
      discipline: row.discipline,
      topic: row.topic || "Não classificado",
      difficulty: row.difficulty || "Não classificada",
      examBoard: row.board,
      examName: row.exam_name,
      examYear: row.exam_year,
      roleName: row.role_name || "",
      databaseQuestionId: row.published_question_id,
    },
    source,
    question,
    sourceSnapshot,
    sourceSnapshotSha256: hashSourceSnapshot(sourceSnapshot),
    goldAnswerKey: {
      answer: String(row.suggested_answer).toLowerCase(),
      sourceUrl: row.gabarito_source_url,
      documentSha256: row.gabarito_document_sha256 || null,
    },
    tutorResponse: null,
    tutorResponseMetadata: null,
    reviewers: [
      {
        role: "subject-matter-expert",
        reviewerId: null,
        reviewedAt: null,
        reviewedResponseSha256: null,
        assessment: {
          transcriptionFaithful: null,
          answerKeyCorrect: null,
          explanationFaithful: null,
          classificationCorrect: null,
        },
      },
      {
        role: "pedagogical-reviewer",
        reviewerId: null,
        reviewedAt: null,
        reviewedResponseSha256: null,
        assessment: {
          explanationFaithful: null,
          distractorsValid: null,
        },
      },
    ],
  };
  });

  const byExam = {};
  for (const item of cases) {
    const key = `${item.metadata.examBoard} | ${item.metadata.examName}`;
    byExam[key] = (byExam[key] || 0) + 1;
  }
  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    purpose: "human-reviewed-tutor-evaluation-only",
    selection: { seed, requestedLimit: limit, selected: cases.length, byExam },
    safeguards: {
      readOnlyExport: true,
      excludedQuestionIdsAlreadyUsedInTraining: true,
      noStudentData: true,
      noModelResponseGenerated: true,
      noReviewerDecisionPrefilled: true,
      split: "test",
    },
    cases,
  };
}
