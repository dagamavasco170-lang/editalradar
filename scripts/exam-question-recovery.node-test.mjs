import test from "node:test";
import assert from "node:assert/strict";
import { buildQuestionRecoveryCandidates } from "./exam-question-recovery.mjs";

test("creates bounded recovery candidates from incomplete-question diagnostics", () => {
  const report = buildQuestionRecoveryCandidates({
    pages: [{ page: 4, text: "Original PDF text" }],
    diagnostics: [
      { page: 4, questionNumber: 12, rejectionReasons: ["option_count_out_of_range"] },
      { page: 4, questionNumber: 13, rejectionReasons: ["suspicious_word_spacing"] }
    ]
  });
  assert.equal(report.candidateCount, 2);
  assert.equal(report.candidates[0].priority, "high");
  assert.equal(report.candidates[0].pageTextAvailable, true);
  assert.equal(report.candidates[0].autoRecovered, false);
  assert.equal(report.candidates[0].autoPublished, false);
});

test("flags visual dependencies for explicit human inspection", () => {
  const report = buildQuestionRecoveryCandidates({
    diagnostics: [{ page: 2, questionNumber: 5, prompt: "Observe o gráfico abaixo.", rejectionReasons: [] }]
  });
  assert.equal(report.candidates[0].visualDependency, true);
  assert.equal(report.candidates[0].visualReviewRequired, true);
});

test("deduplicates diagnostics and respects maximum limit", () => {
  const diagnostics = Array.from({ length: 8 }, (_, index) => ({
    page: 1, questionNumber: index + 1, rejectionReasons: ["prompt_too_short"]
  }));
  diagnostics.push(diagnostics[0]);
  const report = buildQuestionRecoveryCandidates({ diagnostics, limit: 3 });
  assert.equal(report.candidateCount, 3);
  assert.equal(report.truncated, true);
});

test("ignores diagnostics without actionable reasons or visual signals", () => {
  const report = buildQuestionRecoveryCandidates({
    diagnostics: [{ page: 1, questionNumber: 1, rejectionReasons: ["unknown_reason"] }]
  });
  assert.deepEqual(report.candidates, []);
});
