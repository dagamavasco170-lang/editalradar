export function countAutoPublishEligibleQuestions(items) {
  return (Array.isArray(items) ? items : []).filter(
    (item) => item?.evidence?.autoPublishEligible === true,
  ).length;
}

export function reconcileBookletEligibility(report, items, reason) {
  let newlyQuarantined = 0;
  for (const item of Array.isArray(items) ? items : []) {
    const wasEligible = item?.evidence?.autoPublishEligible === true;
    if (wasEligible) {
      const officialAnswer = String(item.answer ?? "")
        .trim()
        .toUpperCase();
      if (!officialAnswer || officialAnswer === "ANULADA") {
        report.annulledOrMissing += 1;
      } else {
        report.quarantined += 1;
        report.quarantineReasons.push({
          booklet: item.evidence.proofUrl || null,
          question: item.question?.source_question_number ?? null,
          reasons: [reason],
        });
        newlyQuarantined += 1;
      }
    }
    if (item?.evidence) {
      item.evidence.autoPublishEligible = false;
      item.evidence.bookletGatePassed = false;
      item.evidence.questionNumberSetComplete = false;
      item.evidence.manualReviewReasons = [
        ...new Set([...(item.evidence.manualReviewReasons || []), reason]),
      ];
    }
  }
  return newlyQuarantined;
}
