const SOURCE_AUTHORITY = Object.freeze({
  official_primary: 5,
  binding_judicial: 5,
  peer_reviewed: 4,
  institutional_reference: 3,
  licensed_secondary: 2,
  user_report: 1,
  model_output: 0,
});

const REQUIRED_AUTHORITY = 3;
const MIN_INDEPENDENT_PUBLISHERS = 2;
const MIN_REVIEWERS = 2;
const MIN_REVIEWER_CONFIDENCE = 0.9;

const text = (value) => String(value ?? "").trim();
const normalized = (value) => text(value)
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .toLocaleLowerCase("pt-BR")
  .replace(/[^\p{L}\p{N}]+/gu, " ")
  .trim();

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(value)) return false;
  return Number.isFinite(Date.parse(value));
}

function validHttpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && Boolean(url.hostname) && !url.username && !url.password;
  } catch {
    return false;
  }
}

function normalizeScope(scope) {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
  const subject = normalized(scope.subject);
  const jurisdiction = normalized(scope.jurisdiction);
  const population = normalized(scope.population);
  if (!subject || !jurisdiction) return null;
  return { subject, jurisdiction, population };
}

export function sameBeliefScope(left, right) {
  const a = normalizeScope(left);
  const b = normalizeScope(right);
  return Boolean(a && b
    && a.subject === b.subject
    && a.jurisdiction === b.jurisdiction
    && a.population === b.population);
}

function validateEvidence(item, nowMs) {
  const errors = [];
  if (!item || typeof item !== "object" || Array.isArray(item)) return { valid: false, errors: ["invalid-evidence-object"] };
  if (!text(item.id) || !text(item.sourceId) || !text(item.publisherKey)) errors.push("missing-evidence-identity");
  if (!text(item.title) || text(item.title).length < 2) errors.push("missing-evidence-title");
  if (!validHttpsUrl(item.url)) errors.push("invalid-evidence-url");
  if (!text(item.excerpt) || text(item.excerpt).length < 20) errors.push("missing-evidence-excerpt");
  if (item.verified !== true) errors.push("evidence-not-verified");
  if (!Object.prototype.hasOwnProperty.call(SOURCE_AUTHORITY, item.sourceType)) errors.push("unknown-evidence-source-type");
  else if (SOURCE_AUTHORITY[item.sourceType] < REQUIRED_AUTHORITY) errors.push("evidence-authority-too-low");
  if (!["supports_candidate", "contradicts_candidate"].includes(item.relation)) errors.push("invalid-evidence-relation");
  if (!validDate(item.publishedAt) || !validDate(item.retrievedAt)) errors.push("invalid-evidence-date");
  else {
    const publishedAt = Date.parse(item.publishedAt);
    const retrievedAt = Date.parse(item.retrievedAt);
    if (publishedAt > retrievedAt || retrievedAt > nowMs) errors.push("evidence-date-order-invalid");
  }
  return { valid: errors.length === 0, errors };
}

function averageAuthority(evidence = []) {
  const scores = evidence.map(item => SOURCE_AUTHORITY[item?.sourceType]).filter(Number.isFinite);
  return scores.length ? scores.reduce((sum, score) => sum + score, 0) / scores.length : 0;
}

function latestEvidenceDate(evidence = []) {
  return evidence.reduce((latest, item) => {
    const date = Date.parse(item?.publishedAt ?? "");
    return Number.isFinite(date) ? Math.max(latest, date) : latest;
  }, 0);
}

function assessEvidence(evidence, nowMs) {
  const errors = [];
  if (!Array.isArray(evidence)) return { valid: false, errors: ["evidence-must-be-array"], supporting: [] };
  const ids = new Set();
  const sourceIds = new Set();
  const publishers = new Set();
  const supporting = [];
  let hasContradiction = false;

  for (const item of evidence) {
    const result = validateEvidence(item, nowMs);
    errors.push(...result.errors);
    if (!result.valid) continue;
    if (ids.has(item.id)) errors.push("duplicate-evidence-id");
    ids.add(item.id);
    if (item.relation === "contradicts_candidate") {
      hasContradiction = true;
      continue;
    }
    supporting.push(item);
    sourceIds.add(item.sourceId);
    publishers.add(normalized(item.publisherKey));
  }

  if (hasContradiction) errors.push("conflicting-evidence");
  if (supporting.length < 2
      || sourceIds.size < MIN_INDEPENDENT_PUBLISHERS
      || publishers.size < MIN_INDEPENDENT_PUBLISHERS) {
    errors.push("insufficient-independent-evidence");
  }
  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    supporting,
    publisherCount: publishers.size,
    sourceCount: sourceIds.size,
    authority: averageAuthority(supporting),
    latestPublishedAt: latestEvidenceDate(supporting),
  };
}

function assessReviewers(assessments, evidenceIds) {
  const errors = [];
  if (!Array.isArray(assessments)) return { valid: false, errors: ["reviewers-must-be-array"], averageConfidence: 0 };
  const reviewerIds = new Set();
  for (const assessment of assessments) {
    if (!assessment || typeof assessment !== "object" || Array.isArray(assessment)) {
      errors.push("invalid-review-assessment");
      continue;
    }
    const reviewerId = text(assessment.reviewerId);
    if (!reviewerId) errors.push("missing-reviewer-id");
    else if (reviewerIds.has(reviewerId)) errors.push("reviewers-not-independent");
    else reviewerIds.add(reviewerId);
    if (assessment.verdict !== "supports_candidate") errors.push("reviewer-does-not-support-candidate");
    if (!Number.isFinite(assessment.confidence)
      || assessment.confidence < MIN_REVIEWER_CONFIDENCE
      || assessment.confidence > 1) errors.push("reviewer-confidence-too-low");
    if (!text(assessment.rationale) || text(assessment.rationale).length < 20) errors.push("reviewer-rationale-too-short");
    if (!Array.isArray(assessment.evidenceIds)
      || !assessment.evidenceIds.some(id => evidenceIds.has(id))) errors.push("reviewer-evidence-not-linked");
  }
  if (reviewerIds.size < MIN_REVIEWERS) errors.push("insufficient-independent-reviewers");
  const confidenceValues = assessments
    .map(item => item?.confidence)
    .filter(value => Number.isFinite(value) && value >= 0 && value <= 1);
  return {
    valid: errors.length === 0,
    errors: [...new Set(errors)],
    averageConfidence: confidenceValues.length
      ? confidenceValues.reduce((sum, value) => sum + value, 0) / confidenceValues.length
      : 0,
  };
}

function decision(action, accepted, reasons, currentBelief = null, details = {}) {
  return {
    accepted,
    action,
    reasons: [...new Set(reasons)],
    belief: accepted ? details.belief : currentBelief,
    revision: accepted ? details.revision : null,
    confidence: accepted ? details.confidence : null,
    audit: details.audit ?? {},
    limitations: [
      "Esta função aplica critérios determinísticos; não comprova, sozinha, a identidade real dos revisores nem a verdade material das fontes.",
      "A decisão precisa ser persistida com histórico imutável e pode exigir revisão humana em caso de conflito.",
    ],
  };
}

/**
 * Applies an evidence gate to a proposed belief change.
 * It never fetches sources or invents independent reviewers; the caller must supply verified evidence and assessments.
 */
export function evaluateBeliefRevision({
  currentBelief = null,
  candidate,
  evidence = [],
  assessments = [],
  now = new Date(),
} = {}) {
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(nowMs)) {
    return decision("needs_review", false, ["invalid-evaluation-date"], currentBelief);
  }
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)
      || !text(candidate.key) || text(candidate.key).length > 180
      || text(candidate.claim).length < 12) {
    return decision("needs_review", false, ["invalid-candidate-claim"], currentBelief);
  }
  const candidateScope = normalizeScope(candidate.scope);
  if (!candidateScope) {
    return decision("needs_review", false, ["candidate-scope-required"], currentBelief);
  }
  if (candidate.timeSensitive !== undefined && typeof candidate.timeSensitive !== "boolean") {
    return decision("needs_review", false, ["invalid-time-sensitive-flag"], currentBelief);
  }

  const evidenceResult = assessEvidence(evidence, nowMs);
  const evidenceIds = new Set(evidenceResult.supporting.map(item => item.id));
  const reviewerResult = assessReviewers(assessments, evidenceIds);
  const reasons = [...evidenceResult.errors, ...reviewerResult.errors];
  if (!evidenceResult.valid || !reviewerResult.valid) {
    return decision(
      evidenceResult.errors.includes("conflicting-evidence") ? "contested" : "needs_review",
      false,
      reasons.length ? reasons : ["evidence-gate-not-satisfied"],
      currentBelief,
      { audit: { sourceCount: evidenceResult.sourceCount, publisherCount: evidenceResult.publisherCount } },
    );
  }

  const confidence = Math.min(0.99, Math.max(0.5,
    reviewerResult.averageConfidence * 0.7 + (evidenceResult.authority / 5) * 0.3));
  const claim = text(candidate.claim);
  const nextVersion = Math.max(0, Number(currentBelief?.version) || 0) + 1;
  const audit = {
    independentSourceCount: evidenceResult.sourceCount,
    independentPublisherCount: evidenceResult.publisherCount,
    averageSourceAuthority: Number(evidenceResult.authority.toFixed(3)),
    reviewerCount: assessments.length,
    averageReviewerConfidence: Number(reviewerResult.averageConfidence.toFixed(3)),
    latestEvidencePublishedAt: new Date(evidenceResult.latestPublishedAt).toISOString(),
  };

  if (!currentBelief) {
    const belief = {
      key: text(candidate.key), claim, scope: candidateScope,
      status: "active", confidence, version: 1,
      timeSensitive: candidate.timeSensitive === true,
      evidence: evidenceResult.supporting,
      lastVerifiedAt: new Date(nowMs).toISOString(),
    };
    return decision("apply_new", true, ["candidate-passed-evidence-and-review-gates"], null, {
      belief, revision: { version: 1, action: "apply_new", previousClaim: null, nextClaim: claim, evidence: evidenceResult.supporting, assessments },
      confidence, audit,
    });
  }

  if (text(currentBelief.key) !== text(candidate.key)) {
    return decision("needs_review", false, ["belief-key-mismatch"], currentBelief, { audit });
  }
  if (!sameBeliefScope(currentBelief.scope, candidateScope)) {
    return decision("needs_review", false, ["scope-mismatch"], currentBelief, { audit });
  }
  if (currentBelief.status !== "active") {
    return decision("needs_review", false, ["current-belief-not-active"], currentBelief, { audit });
  }

  const currentEvidence = Array.isArray(currentBelief.evidence) ? currentBelief.evidence : [];
  const currentLatest = Math.max(
    latestEvidenceDate(currentEvidence),
    Date.parse(currentBelief.lastVerifiedAt ?? "") || 0,
  );
  const candidateIsNewer = evidenceResult.latestPublishedAt > currentLatest;
  const timeSensitive = candidate.timeSensitive === true || currentBelief.timeSensitive === true;
  if (timeSensitive && !candidateIsNewer) {
    return decision("keep_current", false, ["time-sensitive-evidence-is-not-newer"], currentBelief, { audit });
  }

  const previousClaim = text(currentBelief.claim);
  if (normalized(previousClaim) === normalized(claim)) {
    const belief = {
      ...currentBelief,
      confidence: Math.max(Number(currentBelief.confidence) || 0, confidence),
      version: nextVersion,
      evidence: [...currentEvidence, ...evidenceResult.supporting],
      lastVerifiedAt: new Date(nowMs).toISOString(),
    };
    return decision("reinforce", true, ["existing-claim-reconfirmed"], currentBelief, {
      belief, revision: { version: nextVersion, action: "reinforce", previousClaim, nextClaim: claim, evidence: evidenceResult.supporting, assessments },
      confidence: belief.confidence, audit,
    });
  }

  const currentAuthority = averageAuthority(currentEvidence);
  const evidenceIsStronger = evidenceResult.authority > currentAuthority
    || (evidenceResult.authority >= currentAuthority && candidateIsNewer);
  if (!evidenceIsStronger) {
    return decision("keep_current", false, ["candidate-evidence-not-stronger-than-current"], currentBelief, { audit });
  }

  const belief = {
    key: text(candidate.key), claim, scope: candidateScope,
    status: "active", confidence, version: nextVersion,
    timeSensitive,
    evidence: evidenceResult.supporting,
    lastVerifiedAt: new Date(nowMs).toISOString(),
    supersedesVersion: Number(currentBelief.version) || 1,
  };
  return decision("correct_previous", true, ["stronger-or-newer-evidence-supports-revision"], currentBelief, {
    belief,
    revision: { version: nextVersion, action: "correct_previous", previousClaim, nextClaim: claim, evidence: evidenceResult.supporting, assessments },
    confidence, audit,
  });
}

export const BELIEF_SOURCE_AUTHORITY = SOURCE_AUTHORITY;
