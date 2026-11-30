/**
 * Lightweight, deterministic evaluation helpers for the Radar AI pipeline.
 * Structural/provenance checks do not certify factual accuracy or entailment.
 */
export function evaluateAnswer(answer, retrievedSources = []) {
  const text = String(answer?.text ?? "").trim();
  const references = Array.isArray(answer?.references) ? answer.references : [];
  const issues = [];
  if (!text) issues.push("empty-answer");
  if (!references.length && retrievedSources.length) issues.push("missing-answer-references");
  const sourceUrls = new Set(retrievedSources.map(source => source.url).filter(Boolean));
  const unmatchedReferences = references.filter(reference => !reference?.url || (sourceUrls.size && !sourceUrls.has(reference.url)));
  if (unmatchedReferences.length) issues.push("unmatched-references");
  const evidenceCoverage = retrievedSources.length ? references.length / retrievedSources.length : 0;
  return {
    passed: issues.length === 0,
    issues,
    metrics: {
      hasText: Boolean(text),
      referenceCount: references.length,
      retrievedSourceCount: retrievedSources.length,
      matchedReferenceCount: references.length - unmatchedReferences.length,
      evidenceCoverage: Math.min(1, evidenceCoverage),
    },
    limitations: ["This evaluation checks answer structure and source matching only; it does not determine factual accuracy or reasoning quality."],
  };
}

const normalizeEvidenceText = value => String(value ?? "")
  .normalize("NFC")
  .replace(/\s+/gu, " ")
  .trim()
  .toLocaleLowerCase("pt-BR");

/**
 * Validates a tutor response against the exact retrieved excerpts it claims to use.
 * Each factual claim must carry evidence entries { sourceId, quote }.
 */
export function evaluateTutorAnswer(answer, retrievedSources = []) {
  const issues = [];
  const sourcesById = new Map();
  for (const source of retrievedSources.filter(item => item?.id || item?.sourceId)) {
    const sourceId = String(source.sourceId ?? source.id);
    const entries = sourcesById.get(sourceId) ?? [];
    entries.push(source);
    sourcesById.set(sourceId, entries);
  }
  const claims = Array.isArray(answer?.claims) ? answer.claims : [];
  const references = Array.isArray(answer?.references) ? answer.references : [];
  const pedagogy = answer?.pedagogy && typeof answer.pedagogy === "object" ? answer.pedagogy : {};

  if (!String(answer?.text ?? "").trim()) issues.push("empty-answer");
  if (!claims.length) issues.push("missing-auditable-claims");
  if (!retrievedSources.length) issues.push("no-retrieved-evidence");

  let supportedClaims = 0;
  let invalidEvidenceCount = 0;
  for (const claim of claims) {
    const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
    if (!String(claim?.text ?? "").trim() || !evidence.length) {
      invalidEvidenceCount += 1;
      continue;
    }
    const supported = evidence.some(item => {
      const sourceEntries = sourcesById.get(String(item?.sourceId ?? "")) ?? [];
      const quote = normalizeEvidenceText(item?.quote);
      return quote.length >= 8 && sourceEntries.some(source => normalizeEvidenceText(source.text).includes(quote));
    });
    if (supported) supportedClaims += 1;
    else invalidEvidenceCount += 1;
  }
  if (invalidEvidenceCount) issues.push("unsupported-or-untraceable-claims");

  const sourceUrls = new Set(retrievedSources.map(source => source?.url).filter(Boolean));
  const validReferences = references.filter(reference =>
    reference?.url && sourceUrls.has(reference.url)
    && (!reference.sourceId || sourcesById.has(String(reference.sourceId)))
  );
  if (retrievedSources.length && !validReferences.length) issues.push("missing-matched-references");

  const steps = Array.isArray(pedagogy.steps) ? pedagogy.steps.filter(step => String(step).trim()) : [];
  const alternatives = Array.isArray(pedagogy.alternatives) ? pedagogy.alternatives.filter(item => String(item?.analysis ?? item).trim()) : [];
  const pedagogyChecks = {
    hasStepByStep: steps.length >= 2,
    analyzesAlternatives: alternatives.length >= 2,
    hasTakeaway: String(pedagogy.takeaway ?? "").trim().length >= 12,
    hasNextStep: String(pedagogy.nextStep ?? "").trim().length >= 8,
  };
  if (Object.values(pedagogyChecks).some(passed => !passed)) issues.push("incomplete-pedagogical-explanation");

  return {
    passed: issues.length === 0,
    issues,
    metrics: {
      claimCount: claims.length,
      supportedClaimCount: supportedClaims,
      claimEvidenceCoverage: claims.length ? supportedClaims / claims.length : 0,
      matchedReferenceCount: validReferences.length,
      retrievedSourceCount: retrievedSources.length,
      pedagogyChecks,
      pedagogyScore: Object.values(pedagogyChecks).filter(Boolean).length / 4,
    },
    limitations: [
      "Exact quote matching verifies traceability to retrieved text, not whether the quote logically entails the claim.",
      "Pedagogical checks measure response completeness, not teaching effectiveness or factual correctness; human review remains necessary.",
    ],
  };
}

export function evaluateQuestion(question) {
  const errors = [];
  if (!question || typeof question !== "object") return { passed: false, issues: ["invalid-question-object"] };
  if (!String(question.statement ?? "").trim()) errors.push("missing-statement");
  if (!Array.isArray(question.options) || question.options.length !== 5) errors.push("wrong-option-count");
  if (!Number.isInteger(question.correctIndex) || question.correctIndex < 0 || question.correctIndex > 4) errors.push("invalid-answer-key");
  if (!String(question.explanation ?? "").trim()) errors.push("missing-explanation");
  if (!Array.isArray(question.references) || question.references.length === 0) errors.push("missing-sources");
  return { passed: errors.length === 0, issues: errors, limitations: ["Structural checks cannot certify originality, factual accuracy, or answer-key correctness."] };
}
