import { describe, expect, it } from "vitest";
import { hashTutorResponse, runHumanReviewedTutorBenchmark } from "./human-reviewed-tutor-benchmark.js";
import { hashSourceSnapshot } from "./source-snapshot.js";

const tutorResponse = {
  text: "Explicação sintética do professor, com raciocínio e análise dos distratores.",
};
const responseHash = hashTutorResponse(tutorResponse);
const validCase = {
  id: "synthetic-case-001",
  source: {
    officialPdf: true,
    url: "https://example.invalid/synthetic-official-exam.pdf",
    documentSha256: "a".repeat(64),
    page: 3,
    questionNumber: 12,
    answerKeyUrl: "https://example.invalid/synthetic-answer-key.pdf",
    answerKeySha256: "b".repeat(64),
    rightsBasis: "official_publication",
    rightsReviewStatus: "accepted",
    officialReleaseVerified: true,
  },
  question: {
    prompt: "Enunciado sintético completo para avaliação do professor.",
    options: [
      { id: "a", text: "Alternativa A." },
      { id: "b", text: "Alternativa B." },
    ],
  },
  goldAnswerKey: {
    answer: "b",
    sourceUrl: "https://example.invalid/synthetic-answer-key.pdf",
    documentSha256: "b".repeat(64),
  },
  tutorResponse,
  tutorResponseMetadata: {
    model: "fixture-model",
    promptVersion: "fixture-prompt-v1",
    generatedAt: "2026-12-01T09:00:00.000Z",
    responseSha256: responseHash,
    sourceSnapshotSha256: "d".repeat(64),
  },
  reviewers: [
    {
      role: "subject-matter-expert",
      reviewerId: "reviewer-law-01",
      reviewedAt: "2026-12-01T10:00:00.000Z",
      reviewedResponseSha256: responseHash,
      assessment: {
        transcriptionFaithful: true,
        answerKeyCorrect: true,
        explanationFaithful: true,
        classificationCorrect: true,
      },
    },
    {
      role: "pedagogical-reviewer",
      reviewerId: "reviewer-ped-01",
      reviewedAt: "2026-12-01T11:00:00.000Z",
      reviewedResponseSha256: responseHash,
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

validCase.sourceSnapshot = { source: validCase.source, question: validCase.question };
validCase.sourceSnapshotSha256 = hashSourceSnapshot(validCase.sourceSnapshot);
validCase.tutorResponseMetadata.sourceSnapshotSha256 = validCase.sourceSnapshotSha256;

describe("human-reviewed tutor benchmark", () => {
  it("rejects a gold answer that does not exist among the official alternatives", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      goldAnswerKey: { ...validCase.goldAnswerKey, answer: "f" },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("gold-answer-not-present-in-options");
  });

  it("rejects duplicate alternative identifiers", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      question: { ...validCase.question, options: [
        ...validCase.question.options,
        { id: "A", text: "Alternativa duplicada." },
      ] },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("invalid-official-question-options");
  });

  it("recalculates and verifies the canonical source snapshot digest", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      tutorResponseMetadata: {
        ...validCase.tutorResponseMetadata,
        sourceSnapshotSha256: "e".repeat(64),
      },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("tutor-source-snapshot-sha256-mismatch");
  });

  it("rejects a snapshot detached from the question and source metadata", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      sourceSnapshot: {
        ...validCase.sourceSnapshot,
        question: { ...validCase.question, prompt: "Outro enunciado." },
      },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("tutor-source-snapshot-content-mismatch");
  });

  it("scores a real tutor response with independent and criterion-attributed reviews", () => {
    const result = runHumanReviewedTutorBenchmark([validCase]);
    expect(result.passed).toBe(true);
    expect(result.metrics.cases).toBe(1);
    expect(result.metrics.byCriterion.explanationFaithful.passRate).toBe(1);
    expect(result.metrics.byDimension.discipline["Direito Constitucional"].cases).toBe(1);
    expect(result.results[0].response.responseSha256).toBe(responseHash);
  });

  it("excludes a case when no actual tutor response was generated", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      tutorResponse: null,
      tutorResponseMetadata: null,
    }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.cases).toBe(0);
    expect(result.rejectedCases[0].errors).toContain("missing-tutor-response");
  });

  it("requires both reviewers to attest to the same immutable response hash", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [
        validCase.reviewers[0],
        { ...validCase.reviewers[1], reviewedResponseSha256: "e".repeat(64) },
      ],
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("reviewed-response-hash-mismatch-pedagogical-reviewer");
  });

  it("rejects a tutor response whose content no longer matches its stored hash", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      tutorResponse: { ...validCase.tutorResponse, text: "Resposta alterada depois da revisão." },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("tutor-response-sha256-mismatch");
  });

  it("requires an approved official answer-key source", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      source: { ...validCase.source, rightsReviewStatus: "not_reviewed" },
    }]);
    expect(result.passed).toBe(false);
    expect(result.rejectedCases[0].errors).toContain("source-rights-review-not-accepted");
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

  it("fails a case when the subject-matter reviewer finds a transcription mismatch with the official PDF", () => {
    const result = runHumanReviewedTutorBenchmark([{
      ...validCase,
      reviewers: [{
        ...validCase.reviewers[0],
        assessment: { ...validCase.reviewers[0].assessment, transcriptionFaithful: false },
      }, validCase.reviewers[1]],
    }]);
    expect(result.passed).toBe(false);
    expect(result.metrics.byCriterion.transcriptionFaithful.failed).toBe(1);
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
