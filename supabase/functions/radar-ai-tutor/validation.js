const normalize = (value) =>
  String(value ?? "")
    .normalize("NFC")
    .replace(/\s+/gu, " ")
    .trim()
    .toLocaleLowerCase("pt-BR");

const isHttpsUrl = (value) => {
  try {
    const url = new URL(String(value ?? ""));
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
};

/**
 * Mirrors the public study_questions SELECT eligibility rules because the tutor
 * reads with service_role and therefore does not inherit the student's RLS filter.
 * Official imports still pass through the stricter provenance adapter afterward.
 */
export function isTutorQuestionEligibleByRights(question) {
  if (!question || question.published !== true) return false;
  const license = String(question.license_status ?? "");
  const origin = String(question.origin ?? "");
  const reviewed = ["auto_approved", "admin_approved"].includes(
    String(question.review_status ?? ""),
  );

  if (license === "original_content") {
    return origin === "ai_generated" && reviewed;
  }
  if (license === "official_publication") {
    return (
      origin === "exam_import" &&
      question.rights_basis === "official_publication" &&
      reviewed
    );
  }
  if (license === "public_domain") return true;
  if (["permission_granted", "cc_by", "cc_by_sa"].includes(license)) {
    return isHttpsUrl(question.license_proof_url);
  }
  return false;
}

export function validateTutorCandidate(
  candidate,
  source,
  expectedOptions = [],
) {
  const issues = [];
  const sourceId = String(source?.id ?? "");
  const sourceUrl = String(source?.url ?? "");
  const sourceText = String(source?.text ?? "");
  const claims = Array.isArray(candidate?.claims) ? candidate.claims : [];
  const references = Array.isArray(candidate?.references)
    ? candidate.references
    : [];
  const pedagogy =
    candidate?.pedagogy && typeof candidate.pedagogy === "object"
      ? candidate.pedagogy
      : {};
  const steps = Array.isArray(pedagogy.steps)
    ? pedagogy.steps.filter((item) => typeof item === "string" && item.trim())
    : [];
  const alternatives = Array.isArray(pedagogy.alternatives)
    ? pedagogy.alternatives.filter(
        (item) => item && String(item.analysis ?? "").trim(),
      )
    : [];

  if (typeof candidate?.text !== "string" || !candidate.text.trim())
    issues.push("empty-answer");
  if (!claims.length) issues.push("missing-auditable-claims");

  let supportedClaims = 0;
  const claimEvidenceReview = claims.map((claim, index) => {
    const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
    const verifiedQuotes = evidence
      .filter(
        (item) =>
          String(item?.sourceId ?? "") === sourceId &&
          String(item?.quote ?? "").length >= 8 &&
          sourceText.includes(String(item.quote)),
      )
      .map((item) => ({ sourceId, quote: String(item.quote) }));
    return {
      claimIndex: index,
      claim: typeof claim?.text === "string" ? claim.text : "",
      evidence: verifiedQuotes,
      decision: "pending",
    };
  });
  for (const [index, claim] of claims.entries()) {
    const evidence = Array.isArray(claim?.evidence) ? claim.evidence : [];
    const supported =
      typeof claim?.text === "string" &&
      claim.text.trim() &&
      claimEvidenceReview[index].evidence.length > 0;
    if (supported) supportedClaims += 1;
    else issues.push("unsupported-or-untraceable-claims");
  }

  const matchingReferences = references.filter(
    (reference) =>
      String(reference?.sourceId ?? "") === sourceId &&
      String(reference?.url ?? "") === sourceUrl,
  );
  if (!matchingReferences.length) issues.push("missing-matched-references");
  if (
    steps.length < 2 ||
    alternatives.length < 2 ||
    String(pedagogy.takeaway ?? "").trim().length < 12 ||
    String(pedagogy.nextStep ?? "").trim().length < 8
  ) {
    issues.push("incomplete-pedagogical-explanation");
  }
  const expectedIds = expectedOptions
    .map((value) =>
      String(value ?? "")
        .trim()
        .toLocaleUpperCase("en-US"),
    )
    .filter(Boolean);
  if (expectedIds.length) {
    const actualIds = alternatives.map((item) =>
      String(item.option ?? "")
        .trim()
        .toLocaleUpperCase("en-US"),
    );
    const uniqueActualIds = new Set(actualIds);
    if (
      actualIds.length !== expectedIds.length ||
      uniqueActualIds.size !== expectedIds.length ||
      expectedIds.some((id) => !uniqueActualIds.has(id))
    ) {
      issues.push("incomplete-alternative-analysis");
    }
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
  const acceptedIds = new Set([
    String(questionId),
    "licensed-" + String(questionId),
  ]);
  return attempts.some(
    (attempt) =>
      acceptedIds.has(String(attempt?.questionId ?? "")) &&
      typeof attempt?.correct === "boolean",
  );
}
