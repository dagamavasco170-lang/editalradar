import test from "node:test";
import assert from "node:assert/strict";
import {
  countAutoPublishEligibleQuestions,
  reconcileBookletEligibility,
} from "./official-exam-readiness.mjs";

test(
  "candidatos integralmente em quarentena não são elegíveis para publicação automática",
  () => {
    const candidates = [
      { evidence: { autoPublishEligible: false } },
      { evidence: { autoPublishEligible: false } },
      { evidence: { autoPublishEligible: false } },
    ];

    assert.equal(countAutoPublishEligibleQuestions(candidates), 0);
  },
);

test("conta somente o subconjunto explicitamente elegível", () => {
  const candidates = [
    { evidence: { autoPublishEligible: true } },
    { evidence: { autoPublishEligible: false } },
    { evidence: { autoPublishEligible: true } },
    { evidence: { autoPublishEligible: false } },
  ];

  assert.equal(countAutoPublishEligibleQuestions(candidates), 2);
});

test(
  "bloqueio global move elegíveis restantes para quarentena sem dupla contagem",
  () => {
    const report = {
      quarantined: 1,
      annulledOrMissing: 0,
      quarantineReasons: [],
    };
    const candidates = [
      {
        question: { source_question_number: 1 },
        answer: "a",
        evidence: { autoPublishEligible: true, manualReviewReasons: [] },
      },
      {
        question: { source_question_number: 2 },
        answer: "b",
        evidence: {
          autoPublishEligible: false,
          manualReviewReasons: ["revisão visual"],
        },
      },
    ];

    const moved = reconcileBookletEligibility(
      report,
      candidates,
      "cobertura global incompleta",
    );

    assert.equal(moved, 1);
    assert.equal(countAutoPublishEligibleQuestions(candidates), 0);
    assert.equal(report.quarantined, 2);
    assert.equal(report.annulledOrMissing, 0);
    assert.equal(report.quarantineReasons.length, 1);
    assert.deepEqual(
      candidates.map((item) => item.evidence.questionNumberSetComplete),
      [false, false],
    );
    assert.ok(
      candidates.every((item) =>
        item.evidence.manualReviewReasons.includes(
          "cobertura global incompleta",
        ),
      ),
    );
  },
);

test(
  "questões anuladas ou sem gabarito permanecem separadas da quarentena",
  () => {
    const report = {
      quarantined: 0,
      annulledOrMissing: 0,
      quarantineReasons: [],
    };
    const candidates = [
      {
        question: { source_question_number: 63 },
        answer: "ANULADA",
        evidence: { autoPublishEligible: true, manualReviewReasons: [] },
      },
      {
        question: { source_question_number: 64 },
        answer: null,
        evidence: { autoPublishEligible: true, manualReviewReasons: [] },
      },
    ];

    reconcileBookletEligibility(report, candidates, "bloqueio global");

    assert.equal(report.quarantined, 0);
    assert.equal(report.annulledOrMissing, 2);
    assert.equal(report.quarantineReasons.length, 0);
  },
);
