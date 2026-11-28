const ALLOWED_TASKS = new Set([
  "question-generation", "question-review", "spacing-repair", "source-validation",
  "evidence-evaluation", "belief-revision", "failure-analysis", "tutor-explanation",
  "question-analysis", "error-diagnosis", "study-planning", "exam-analysis",
]);
const SAFE_CODE = /^[a-z0-9][a-z0-9_-]{1,79}$/i;
const SAFE_METRIC_KEY = /^[a-z][a-z0-9_]{0,47}$/i;

function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function sanitizeMetrics(metrics) {
  if (!metrics || typeof metrics !== "object" || Array.isArray(metrics)) return null;
  const output = {};
  for (const [key, value] of Object.entries(metrics).slice(0, 40)) {
    if (!SAFE_METRIC_KEY.test(key)) continue;
    if (typeof value === "number" && Number.isFinite(value)) output[key] = value;
    else if (typeof value === "boolean") output[key] = value;
  }
  return output;
}

/** Builds metadata-only telemetry; raw prompts, answers, and learner identifiers are intentionally excluded. */
export function buildRadarOperationReview({
  operationId, task, component, outcome, metrics = {}, issueCodes = [], sourceRefs = [], createdAt = new Date().toISOString(),
} = {}) {
  const errors = [];
  if (typeof operationId !== "string" || !operationId.trim() || operationId.length > 180) errors.push("invalid-operation-id");
  if (!ALLOWED_TASKS.has(task)) errors.push("unsupported-task");
  if (typeof component !== "string" || !/^[a-z][a-z0-9_-]{1,59}$/i.test(component)) errors.push("invalid-component");
  if (!["completed", "partial", "failed"].includes(outcome)) errors.push("invalid-outcome");
  if (!Number.isFinite(Date.parse(createdAt))) errors.push("invalid-created-at");
  const safeMetrics = sanitizeMetrics(metrics);
  if (safeMetrics === null) errors.push("metrics-must-be-object");
  if (!Array.isArray(issueCodes) || issueCodes.some(code => typeof code !== "string" || !SAFE_CODE.test(code))) errors.push("invalid-issue-codes");
  if (!Array.isArray(sourceRefs) || sourceRefs.length > 20) errors.push("invalid-source-references");

  const safeRefs = [];
  if (Array.isArray(sourceRefs)) {
    for (const source of sourceRefs) {
      if (!source || typeof source !== "object" || Array.isArray(source)
          || typeof source.id !== "string" || !source.id.trim() || source.id.length > 160
          || typeof source.kind !== "string" || !SAFE_CODE.test(source.kind)
          || (source.url !== undefined && !validHttpsUrl(source.url))) {
        errors.push("invalid-source-reference");
        continue;
      }
      safeRefs.push({ id: source.id, kind: source.kind, ...(source.url ? { url: source.url } : {}) });
    }
  }

  if (errors.length) return { valid: false, errors: [...new Set(errors)], record: null };
  const normalizedIssues = [...new Set(issueCodes)].slice(0, 30);
  const reviewStatus = outcome === "failed" ? "failed"
    : outcome === "partial" || normalizedIssues.length ? "needs_review" : "passed";
  return {
    valid: true,
    errors: [],
    record: {
      operation_key: operationId.trim(),
      task,
      component,
      outcome,
      review_status: reviewStatus,
      metrics: safeMetrics,
      issue_codes: normalizedIssues,
      source_refs: safeRefs,
      created_at: new Date(createdAt).toISOString(),
    },
  };
}

export const RADAR_AI_OPERATION_TASKS = Object.freeze([...ALLOWED_TASKS]);
