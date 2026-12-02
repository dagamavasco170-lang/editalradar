const normalize = value => String(value ?? "")
  .normalize("NFC")
  .replace(/\s+/gu, " ")
  .trim()
  .toLocaleLowerCase("pt-BR");

export function validateTutorCandidate(candidate, source) {
  const issues = [];
  const sourceId = String(source?.id ?? "");
  const sourceUrl = String(source?.url ?? "");
  const sourceText = String(source?.text ?? "");
  const claims = Array.isArray(candidate?.claims) ? candidate.claims : [];
  const references = Array.isArray(candidate?.references) ? candidate.references : [];
  const pedagogy = candidate?.pedagogy && typeof candidate.pedagogy === "object" ? candidate.pedagogy : {};
  const steps = Array.isArray(pedagogy.steps) ? pedagogy.steps.filter(item => typeof item === "string" && item.trim()) : [];
  const alternatives = Array.isArray(pedagogy.alternatives) ? pedagogy.alternatives.filter(item => item && String(item.analysis ?? "").trim()) : [];

  if (typeof candidate?.text !== "string" || !candidate.text.trim()) issues.push("empty-answer");
  if (!claims.length) issues.push("missing-auditable-claims");

  let supportedClaims = 0;
  const claimEvidenceReview = claims.map((claim, index) => {
    const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
    const verifiedQuotes = evidence.filter(item =>
      String(item?.sourceId ?? "") === sourceId
      && String(item?.quote ?? "").length >= 8
      && sourceText.includes(String(item.quote))
    ).map(item => ({ sourceId, quote: String(item.quote) }));
    return {
      claimIndex: index,
      claim: typeof claim?.text === "string" ? claim.text : "",
      evidence: verifiedQuotes,
      decision: "pending",
    };
  });
  for (const [index, claim] of claims.entries()) {
    const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
    const supported = typeof claim?.text === "string" && claim.text.trim() && claimEvidenceReview[index].evidence.length > 0;
    if (supported) supportedClaims += 1;
    else issues.push("unsupported-or-untraceable-claims");
  }

  const matchingReferences = references.filter(reference =>
    String(reference?.sourceId ?? "") === sourceId
    && String(reference?.url ?? "") === sourceUrl
  );
  if (!matchingReferences.length) issues.push("missing-matched-references");
  if (steps.length < 2 || alternatives.length < 2
    || String(pedagogy.takeaway ?? "").trim().length < 12
    || String(pedagogy.nextStep ?? "").trim().length < 8) {
    issues.push("incomplete-pedagogical-explanation");
  }

  return {
    passed: issues.length === 0,
    issues: [...new Set(issues)],
    claimEvidenceReview: {
      status: "pending",
      required: true,
      assessment: "literal-match-only; semantic-entailment-not-evaluated",
      items: claimEvidenceReview,
    },
    metrics: {
      claimCount: claims.length,
      supportedClaimCount: supportedClaims,
      matchedReferenceCount: matchingReferences.length,
      stepCount: steps.length,
      alternativeAnalysisCount: alternatives.length,
    },
  };
}

/** A tutor answer is available only after this user has submitted the question. */
export function hasQuestionAttempt(progress, questionId) {
  const attempts = Array.isArray(progress?.attempts) ? progress.attempts : [];
  const acceptedIds = new Set([String(questionId), "licensed-" + String(questionId)]);
  return attempts.some(attempt =>
    acceptedIds.has(String(attempt?.questionId ?? ""))
    && typeof attempt?.correct === "boolean"
  );
}
