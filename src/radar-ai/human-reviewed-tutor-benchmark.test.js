import { describe, expect, it } from "vitest";
import { runHumanReviewedTutorBenchmark } from "./human-reviewed-tutor-benchmark.js";

const validCase = {
  id: "synthetic-case-001",
  source: {
    officialPdf: true,
    url: "https://example.invalid/synthetic-official-exam.pdf",
    documentSha256: "a".repeat(64),
    page: 3,
    questionNumber: 12,
  },
  reviewers: [
    {
      role: "subject-matter-expert",
      reviewerId: "reviewer-law-01",
      reviewedAt: "2026-12-01T10:00:00.000Z",
      assessment: {
        answerKeyCorrect: true,
        explanationFaithful: true,
        classificationCorrect: true,
      },
    },
    {
      role: "pedagogical-reviewer",
      reviewerId: "reviewer-ped-01",
      reviewedAt: "2026-12-01T11:00:00.000Z",
      assessment: {
        explanationFaithful: true,
        distractorsValid: true,
      },
    },
  ],
  metadata: {
    discipline: "Direito Constitucional",
    topic: "Administração Pública",
    difficulty: "Média",
    examBoard: "Fixture sintética",
  },
};

describe("human-reviewed tutor benchmark", () => {
  it("scores a case with independent and criterion-attributed reviews", () => {
    const result = runHumanReviewedTutorBenchmark([validCase]);
    expect(result.passed).toBe(true);
    expect(result.metrics.cases).toBe(1);
    expect(result.metrics.byCriterion.explanationFaithful.passRate).toBe(1);
    expect(result.metrics.byDimension.discipline["Direito Constitucional"].cases).toBe(1);
  });

  it("requires both reviewers to approve explanation fidelity", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [
        validCase.reviewers[0],
        {
          ...validCase.reviewers[1],
          assessment: { ...validCase.reviewers[1].assessment, explanationFaithful: false },
        },
      ],
    }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.byCriterion.explanationFaithful.failed).toBe(1);
  });

  it("fails a case when the subject-matter reviewer rejects the answer key", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [{
        ...validCase.reviewers[0],
        assessment: { ...validCase.reviewers[0].assessment, answerKeyCorrect: false },
      }, validCase.reviewers[1]],
    }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.byCriterion.answerKeyCorrect.failed).toBe(1);
  });

  it("excludes cases without both reviewer roles instead of counting them as passes", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [validCase.reviewers[0]],
    }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.cases).toBe(0);
    expect(result.metrics.excluded).toBe(1);
    expect(result.rejectedCases[0].errors).toContain("missing-valid-pedagogical-reviewer-review");
  });

  it("requires independent reviewers", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [
        validCase.reviewers[0],
        { ...validCase.reviewers[1], reviewerId: validCase.reviewers[0].reviewerId },
      ],
    }]);
    expect(result.rejectedCases[0].errors).toContain("reviewers-must-be-independent");
  });

  it("requires official PDF provenance with a valid hash and page locator", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      source: { ...validCase.source, officialPdf: false, documentSha256: "bad", page: 0 },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toEqual(expect.arrayContaining([
      "source-not-confirmed-official-pdf",
      "invalid-source-document-sha256",
      "invalid-source-page",
    ]));
  });

  it("does not claim reviewer identity or model accuracy was independently verified", () => {
    const result = runHumanReviewedTutorBenchmark([validCase]);
    expect(result.limitations.join(" ")).toContain("identity is not independently verified");
    expect(result.limitations.join(" ")).toContain("No model is invoked");
  });

  it("rejects a non-array input", () => {
    expect(() => runHumanReviewedTutorBenchmark(null)).toThrow(/array/);
  });
});
