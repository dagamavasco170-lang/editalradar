const REQUIRED_REVIEWER_ROLES = ["subject-matter-expert", "pedagogical-reviewer"];
const CRITERIA = ["answerKeyCorrect", "explanationFaithful", "distractorsValid", "classificationCorrect"];
const DIMENSIONS = ["discipline", "topic", "difficulty", "examBoard"];
const SHA256 = /^[a-f0-9]{64}$/i;

function isNonEmpty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function isValidTimestamp(value) {
  return isNonEmpty(value) && Number.isFinite(Date.parse(value));
}

function validateCase(testCase) {
  const errors = [];
  if (!isNonEmpty(testCase?.id)) errors.push("missing-id");

  const source = testCase?.source ?? {};
  if (source.officialPdf !== true) errors.push("source-not-confirmed-official-pdf");
  if (!isNonEmpty(source.url) || !/^https:\/\//i.test(source.url)) errors.push("invalid-source-url");
  if (!SHA256.test(String(source.documentSha256 ?? ""))) errors.push("invalid-source-document-sha256");
  if (!Number.isInteger(source.page) || source.page < 1) errors.push("invalid-source-page");
  if (!Number.isInteger(source.questionNumber) || source.questionNumber < 1) errors.push("invalid-source-question-number");

  const reviewers = Array.isArray(testCase?.reviewers) ? testCase.reviewers : [];
  const selected = {};
  for (const role of REQUIRED_REVIEWER_ROLES) {
    const reviewer = reviewers.find(item => item?.role === role);
    if (!reviewer || !isNonEmpty(reviewer.reviewerId) || !isValidTimestamp(reviewer.reviewedAt)) {
      errors.push(`missing-valid-${role}-review`);
      continue;
    }
    selected[role] = reviewer;
  }
  if (selected["subject-matter-expert"] && selected["pedagogical-reviewer"]
      && selected["subject-matter-expert"].reviewerId === selected["pedagogical-reviewer"].reviewerId) {
    errors.push("reviewers-must-be-independent");
  }

  const subjectAssessment = selected["subject-matter-expert"]?.assessment ?? {};
  const pedagogyAssessment = selected["pedagogical-reviewer"]?.assessment ?? {};
  for (const criterion of ["answerKeyCorrect", "explanationFaithful", "classificationCorrect"]) {
    if (typeof subjectAssessment[criterion] !== "boolean") {
      errors.push(`invalid-subject-matter-assessment-${criterion}`);
    }
  }
  for (const criterion of ["explanationFaithful", "distractorsValid"]) {
    if (typeof pedagogyAssessment[criterion] !== "boolean") {
      errors.push(`invalid-pedagogical-assessment-${criterion}`);
    }
  }
  return { errors, reviewers: selected };
}

function summarize(results) {
  const passed = results.filter(result => result.passed).length;
  return {
    cases: results.length,
    passed,
    failed: results.length - passed,
    passRate: results.length ? passed / results.length : 0,
  };
}

function groupResults(results, dimension) {
  const groups = new Map();
  for (const result of results) {
    const key = result.dimensions[dimension];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result);
  }
  return Object.fromEntries(
    [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
      .map(([key, group]) => [key, summarize(group)]),
  );
}

/**
 * Scores only cases carrying independent subject-matter and pedagogical reviews.
 * Each criterion is attributed to the reviewer role responsible for it.
 * Reviewer identity is recorded as an attestation; this function cannot verify it.
 */
export function runHumanReviewedTutorBenchmark(cases = []) {
  if (!Array.isArray(cases)) throw new TypeError("Benchmark cases must be an array.");

  const results = [];
  const rejectedCases = [];
  for (const testCase of cases) {
    const validation = validateCase(testCase);
    if (validation.errors.length) {
      rejectedCases.push({ id: testCase?.id ?? null, errors: validation.errors });
      continue;
    }

    const subject = validation.reviewers["subject-matter-expert"].assessment;
    const pedagogy = validation.reviewers["pedagogical-reviewer"].assessment;
    const criteria = {
      answerKeyCorrect: subject.answerKeyCorrect,
      explanationFaithful: subject.explanationFaithful && pedagogy.explanationFaithful,
      distractorsValid: pedagogy.distractorsValid,
      classificationCorrect: subject.classificationCorrect,
    };
    results.push({
      id: testCase.id,
      passed: Object.values(criteria).every(Boolean),
      criteria,
      reviewerIds: {
        subjectMatter: validation.reviewers["subject-matter-expert"].reviewerId,
        pedagogy: validation.reviewers["pedagogical-reviewer"].reviewerId,
      },
      dimensions: Object.fromEntries(
        DIMENSIONS.map(dimension => {
          const value = String(testCase.metadata?.[dimension] ?? "").trim();
          return [dimension, value || "Não classificada"];
        }),
      ),
      provenance: {
        sourceUrl: testCase.source.url,
        documentSha256: testCase.source.documentSha256.toLowerCase(),
        page: testCase.source.page,
        questionNumber: testCase.source.questionNumber,
      },
    });
  }

  const summary = summarize(results);
  const byCriterion = Object.fromEntries(CRITERIA.map(criterion => {
    const passed = results.filter(result => result.criteria[criterion]).length;
    return [criterion, {
      passed,
      failed: results.length - passed,
      passRate: results.length ? passed / results.length : 0,
    }];
  }));

  return {
    passed: results.length > 0 && rejectedCases.length === 0 && summary.failed === 0,
    metrics: {
      ...summary,
      excluded: rejectedCases.length,
      byCriterion,
      byDimension: Object.fromEntries(
        DIMENSIONS.map(dimension => [dimension, groupResults(results, dimension)]),
      ),
    },
    results,
    rejectedCases,
    limitations: [
      "Only cases with separate subject-matter and pedagogical reviewer attestations are scored; reviewer identity is not independently verified by this function.",
      "The explanation criterion must be approved independently by both reviewer roles.",
      "Source URL, PDF hash, page and question number provide traceability metadata; they do not prove that the PDF transcription or answer key is correct.",
      "The benchmark measures human-adjudicated cases in the supplied sample. It is not representative without a documented sampling plan and adequate coverage.",
      "No model is invoked. Results do not establish performance for model versions or prompts that were not evaluated.",
    ],
  };
}
