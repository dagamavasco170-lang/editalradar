/** Deterministic question-bank analytics; no model training or source ingestion. */
const clean = (value) => typeof value === "string" ? value.trim() : "";
const keyOf = (value) => clean(value).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const finite = (value) => Number.isFinite(value) ? value : null;
const isValidHttpsUrl = (value) => {
  if (typeof value !== "string" || !value.trim()) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname);
  } catch {
    return false;
  }
};

export function validateQuestionRecord(question) {
  const errors = [];
  if (!question || typeof question !== "object" || Array.isArray(question)) return { valid: false, errors: ["question-must-be-object"] };
  if (!clean(question.id)) errors.push("missing-id");
  if (!clean(question.subject)) errors.push("missing-subject");
  if (!clean(question.topic)) errors.push("missing-topic");
  if (!clean(question.statement) || clean(question.statement).length < 20) errors.push("statement-too-short");
  if (!Array.isArray(question.options) || question.options.length < 2) errors.push("options-required");
  else if (question.options.some((option) => typeof option !== "string" || !option.trim())) errors.push("invalid-option");
  if (!Number.isInteger(question.answerIndex) || !Array.isArray(question.options) || question.answerIndex < 0 || question.answerIndex >= question.options.length) errors.push("invalid-answer-index");
  if (question.difficulty !== undefined && !["easy", "medium", "hard"].includes(question.difficulty)) errors.push("invalid-difficulty");
  if (!clean(question.sourceUrl)) errors.push("source-url-required");
  else if (!isValidHttpsUrl(question.sourceUrl)) errors.push("source-url-must-be-https");
  return { valid: errors.length === 0, errors };
}

export function normalizeQuestionRecord(question) {
  const validation = validateQuestionRecord(question);
  if (!validation.valid) return { valid: false, errors: validation.errors };
  return { valid: true, question: {
    id: clean(question.id), subject: clean(question.subject), subjectKey: keyOf(question.subject),
    topic: clean(question.topic), topicKey: keyOf(question.topic), statement: clean(question.statement),
    options: question.options.map((option) => option.trim()), answerIndex: question.answerIndex,
    difficulty: question.difficulty ?? "unrated", board: clean(question.board) || "unspecified", boardKey: keyOf(question.board),
    explanation: clean(question.explanation), sourceUrl: clean(question.sourceUrl),
    tags: Array.isArray(question.tags) ? question.tags.map(clean).filter(Boolean) : [],
  }};
}

function groupBy(items, key) {
  const groups = new Map();
  for (const item of items) {
    const value = item[key] || "unspecified";
    groups.set(value, (groups.get(value) || 0) + 1);
  }
  return groups;
}
const rows = (map, total) => [...map.entries()].map(([key, count]) => ({ key, count, share: total ? Number((count / total).toFixed(4)) : 0 })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));

/** Produces bank/topic/bank-profile statistics using only supplied question records. */
export function analyzeQuestionBank(records = []) {
  const normalized = [];
  const rejected = [];
  const ids = new Set();
  for (const record of records) {
    const result = normalizeQuestionRecord(record);
    if (!result.valid) { rejected.push({ id: record?.id ?? null, errors: result.errors }); continue; }
    if (ids.has(result.question.id)) { rejected.push({ id: result.question.id, errors: ["duplicate-id"] }); continue; }
    ids.add(result.question.id);
    normalized.push(result.question);
  }
  const total = normalized.length;
  const subjects = rows(groupBy(normalized, "subjectKey"), total);
  const topics = rows(groupBy(normalized, "topicKey"), total).map((row) => {
    const matching = normalized.filter((question) => question.topicKey === row.key);
    const subjectCounts = groupBy(matching, "subjectKey");
    return { ...row, subjects: rows(subjectCounts, matching.length), difficulty: rows(groupBy(matching, "difficulty"), matching.length), boards: rows(groupBy(matching, "boardKey"), matching.length) };
  });
  const boards = rows(groupBy(normalized, "boardKey"), total).map((row) => {
    const matching = normalized.filter((question) => question.boardKey === row.key);
    return { ...row, subjects: rows(groupBy(matching, "subjectKey"), matching.length), topics: rows(groupBy(matching, "topicKey"), matching.length), difficulty: rows(groupBy(matching, "difficulty"), matching.length) };
  });
  return { total, rejectedCount: rejected.length, subjects, topics, boards, rejected };
}

/** Extracts plain-topic aliases from composite learner keys. */
function topicAliases(topicKey) {
  const raw = clean(topicKey);
  const normalized = keyOf(raw);
  const parts = raw.split("::").flatMap((part) => part.split(/[|/>]+/)).map(keyOf).filter(Boolean);
  return new Set([normalized, ...parts]);
}

/** Prioritizes weak topics using accuracy, question availability, and explicit edital weight. */
export function recommendPracticeTopics({ questionAnalysis, learningProfile, topicWeights = {}, limit = 10 } = {}) {
  const available = questionAnalysis?.topics || [];
  const learnerTopics = learningProfile?.topics || [];
  const recommendations = learnerTopics.map((topic) => {
    const aliases = topicAliases(topic.topicKey);
    const subjectKey = keyOf(topic.subject);
    const bank = available.find((candidate) => aliases.has(candidate.key)
      && (!subjectKey || !candidate.subjects?.length || candidate.subjects.some((subject) => subject.key === subjectKey)));
    if (!bank) return null;
    const subjectCount = subjectKey ? bank.subjects?.find((subject) => subject.key === subjectKey)?.count : null;
    return { topic, bank: subjectCount === null || subjectCount === undefined ? bank : { ...bank, count: subjectCount } };
  }).filter(Boolean).map(({ topic, bank }) => {
    const weight = Math.min(2, Math.max(0.5, Number(topicWeights[topic.topicKey] ?? 1)));
    const uncertainty = topic.mastery === "insufficient-data" ? 0.3 : 0;
    const weakness = 1 - Math.max(0, Math.min(1, Number(topic.weightedAccuracy ?? 0)));
    const priority = Number(((weakness + uncertainty) * weight * Math.log1p(bank.count)).toFixed(4));
    return { topicKey: topic.topicKey, bankTopicKey: bank.key, questionCount: bank.count, weightedAccuracy: topic.weightedAccuracy ?? null, mastery: topic.mastery ?? "insufficient-data", priority, rationale: topic.mastery === "insufficient-data" ? "Há questões disponíveis, mas ainda faltam tentativas para estimar domínio." : "Prioridade combina desempenho recente, peso do edital e disponibilidade de questões." };
  }).sort((a, b) => b.priority - a.priority).slice(0, Math.max(1, Math.min(50, Math.floor(limit) || 10)));
  return recommendations;
}

/** Checks generated items before they enter a practice session. */
export function validateGeneratedQuestion(question) {
  const errors = validateQuestionRecord(question).errors;
  if (question && typeof question === "object") {
    if (typeof question.explanation !== "string" || question.explanation.trim().length < 20) errors.push("explanation-required-or-too-short");
    if (Array.isArray(question.options) && new Set(question.options.map((option) => clean(option).toLowerCase())).size !== question.options.length) errors.push("duplicate-options");
  }
  return { valid: errors.length === 0, errors };
}


const normalizeStudyOrigin = (value) => {
  const origin = clean(value).toLowerCase().replace(/-/g, "_");
  if (["exam_import", "official", "official_exam"].includes(origin)) return "exam_import";
  if (["licensed", "licensed_question"].includes(origin)) return "licensed";
  if (["generated", "ai_generated"].includes(origin)) return "generated";
  if (["authorial", "authorial_generated", "editalradar"].includes(origin)) return "authorial";
  return origin || "unknown";
};

/**
 * Audits the formats used by the live study screen. This is a structural and
 * provenance check only: it never claims that an answer or explanation is
 * factually or semantically correct.
 *
 * Published licensed/official items with missing metadata stay visible for
 * study, but are marked for review. Structurally unusable items cannot be
 * auto-corrected in the client.
 */
export function inspectStudyQuestion(question) {
  if (!question || typeof question !== "object" || Array.isArray(question)) {
    return { status: "blocked", canAnswer: false, origin: "unknown", errors: ["question-must-be-object"], warnings: [] };
  }

  const errors = [];
  const warnings = [];
  const id = clean(question.id);
  const subject = clean(question.subject || question.discipline);
  const topic = clean(question.topic || question.discipline);
  const statement = clean(question.statement || question.prompt);
  const rawOptions = Array.isArray(question.options) ? question.options : [];
  const origin = normalizeStudyOrigin(question.origin);
  const databaseBacked = question.databaseId !== undefined && question.databaseId !== null && String(question.databaseId).trim() !== "";

  if (!id) errors.push("missing-id");
  if (!subject) errors.push("missing-subject");
  if (!topic) errors.push("missing-topic");
  if (statement.length < 20) errors.push("statement-too-short");
  if (rawOptions.length < 2) errors.push("options-required");

  const optionRows = rawOptions.map((option, index) => {
    if (Array.isArray(option)) return { label: clean(option[0]), key: clean(option[1]) };
    if (typeof option === "string") return { label: clean(option), key: String(index) };
    if (option && typeof option === "object") return { label: clean(option.text || option.label), key: clean(option.id || option.value) };
    return { label: "", key: "" };
  });
  if (optionRows.some(option => !option.label || !option.key)) errors.push("invalid-option");
  const explicitAnswerIndex = Number.isInteger(question.answerIndex) ? question.answerIndex : -1;
  const answerKey = clean(question.answer || question.correctAnswer);
  const inferredAnswerIndex = answerKey ? optionRows.findIndex(option => option.key === answerKey || option.label === answerKey) : -1;
  const answerIndex = explicitAnswerIndex >= 0 ? explicitAnswerIndex : inferredAnswerIndex;
  if (!databaseBacked && (answerIndex < 0 || answerIndex >= rawOptions.length)) errors.push("answer-reference-unavailable");
  if (databaseBacked && rawOptions.length < 2) errors.push("server-graded-options-required");

  const sourceUrl = clean(question.sourceUrl || question.source_url);
  const licenseStatus = clean(question.licenseStatus || question.license_status);
  const rightsBasis = clean(question.rightsBasis || question.rights_basis);
  if (sourceUrl && !isValidHttpsUrl(sourceUrl)) warnings.push("source-url-invalid");

  if (origin === "exam_import" || origin === "licensed") {
    if (!sourceUrl) warnings.push("source-url-required");
    if (!rightsBasis) warnings.push("rights-basis-required");
    if (origin === "licensed" && !licenseStatus) warnings.push("license-status-required");
  } else if (origin === "generated") {
    if (typeof question.explanation === "string" && question.explanation.trim().length > 0 && question.explanation.trim().length < 20) {
      warnings.push("generated-explanation-too-short");
    }
  } else if (origin === "unknown") {
    warnings.push("origin-not-classified");
  }

  const status = errors.length ? "blocked" : warnings.length ? "needs-review" : "ready";
  return {
    id: id || null,
    origin,
    status,
    canAnswer: errors.length === 0,
    errors,
    warnings,
    sourceChecked: Boolean(sourceUrl && isValidHttpsUrl(sourceUrl)),
    answerCheck: databaseBacked ? "server" : "local-record",
  };
}

/** Audits every record entering the primary study bank without silently dropping items. */
export function auditStudyQuestionBank(records = []) {
  const items = (Array.isArray(records) ? records : []).map(inspectStudyQuestion);
  return {
    total: items.length,
    readyCount: items.filter(item => item.status === "ready").length,
    needsReviewCount: items.filter(item => item.status === "needs-review").length,
    blockedCount: items.filter(item => item.status === "blocked").length,
    items,
  };
}
