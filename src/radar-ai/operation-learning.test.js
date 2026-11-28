import { describe, expect, it } from "vitest";
import { buildRadarOperationReview } from "../../supabase/functions/question-factory/operation-learning.js";

describe("Radar AI operation self-review", () => {
  it("records metadata and metrics without copying raw inputs or answers", () => {
    const result = buildRadarOperationReview({
      operationId: "spacing-repair:run-123",
      task: "spacing-repair",
      component: "question-factory",
      outcome: "completed",
      metrics: { requested: 4, repaired: 3, manual_review: 1 },
      sourceRefs: [{ id: "import-123", kind: "official_exam", url: "https://example.gov.br/prova.pdf" }],
    });
    expect(result.valid).toBe(true);
    expect(result.record.review_status).toBe("passed");
    expect(result.record.metrics).toEqual({ requested: 4, repaired: 3, manual_review: 1 });
    expect(result.record).not.toHaveProperty("input");
    expect(result.record).not.toHaveProperty("prompt");
    expect(result.record).not.toHaveProperty("answer");
  });

  it("requires review for partial outcomes and failures", () => {
    const partial = buildRadarOperationReview({
      operationId: "generation:1", task: "question-generation", component: "question-factory",
      outcome: "partial", metrics: { approved: 1, rejected: 2 },
    });
    expect(partial.record.review_status).toBe("needs_review");
    const failed = buildRadarOperationReview({
      operationId: "generation:2", task: "question-generation", component: "question-factory",
      outcome: "failed", metrics: { approved: 0 }, issueCodes: ["question-generation-failed"],
    });
    expect(failed.record.review_status).toBe("failed");
  });

  it("rejects unsupported tasks and unsafe source references", () => {
    const unsupported = buildRadarOperationReview({
      operationId: "op", task: "unknown-task", component: "engine", outcome: "completed",
    });
    expect(unsupported.valid).toBe(false);
    expect(unsupported.errors).toContain("unsupported-task");

    const unsafe = buildRadarOperationReview({
      operationId: "op", task: "source-validation", component: "engine", outcome: "completed",
      sourceRefs: [{ id: "x", kind: "source", url: "https://user:pass@example.com" }],
    });
    expect(unsafe.valid).toBe(false);
    expect(unsafe.errors).toContain("invalid-source-reference");
  });

  it("rejects arbitrary text in metrics and issue codes", () => {
    const result = buildRadarOperationReview({
      operationId: "op", task: "question-review", component: "question-factory", outcome: "completed",
      metrics: { candidate_count: 2, leaked_text: "student@example.com" },
      issueCodes: ["private information"],
    });
    expect(result.valid).toBe(false);
    expect(result.errors).toContain("invalid-issue-codes");
    expect(result.record).toBeNull();
  });
});
