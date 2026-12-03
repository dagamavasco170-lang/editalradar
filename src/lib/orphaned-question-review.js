function positiveInteger(value) {
  if (value === null || value === undefined || String(value).trim() === "") return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number > 0 ? number : null;
}

export function buildOrphanedQuestionReviewRows(questions, imports, answerQuestionIds = null) {
  const rows = Array.isArray(questions) ? questions : [];
  const importRows = Array.isArray(imports) ? imports : [];
  const answerIds = answerQuestionIds instanceof Set ? answerQuestionIds : null;
  const knownFingerprints = new Set(importRows
    .map(row => String(row?.fingerprint || "").toLowerCase())
    .filter(Boolean));

  return rows
    .filter(question => {
      const fingerprint = String(question?.source_fingerprint || "").toLowerCase();
      return !fingerprint || !knownFingerprints.has(fingerprint);
    })
    .map(question => {
      const hash = String(question?.source_document_sha256 || "").toLowerCase();
      const page = positiveInteger(question?.source_page);
      const questionNumber = positiveInteger(question?.source_question_number);
      const examYear = positiveInteger(question?.exam_year);
      const board = String(question?.board || "").trim();
      const examName = String(question?.exam_name || "").trim();
      const pageCandidates = importRows.filter(row =>
        /^[a-f0-9]{64}$/.test(hash)
        && String(row?.source_document_sha256 || "").toLowerCase() === hash
        && page !== null
        && positiveInteger(row?.source_page) === page
      );
      const metadataCandidates = pageCandidates.filter(row =>
        board && String(row?.board || "").trim() === board
        && examName && String(row?.exam_name || "").trim() === examName
        && examYear !== null && positiveInteger(row?.exam_year) === examYear
      );
      const exactLocatorCandidates = metadataCandidates.filter(row =>
        questionNumber !== null
        && positiveInteger(row?.source_question_number) === questionNumber
      );

      let classification = "no_document_page_candidate";
      if (metadataCandidates.length === 1) classification = "unique_page_metadata_candidate_requires_pdf_review";
      else if (metadataCandidates.length > 1) classification = "ambiguous_page_metadata_candidates";
      else if (pageCandidates.length) classification = "page_only_candidate_requires_manual_review";

      const questionId = Number(question.id);
      return {
        id: questionId,
        board: question.board || "",
        exam_name: question.exam_name || "",
        exam_year: examYear,
        discipline: question.discipline || "",
        topic: question.topic || "",
        source_url: question.source_url || "",
        source_document_sha256: hash || "",
        source_page: page,
        source_question_number: questionNumber,
        source_fingerprint: question.source_fingerprint || "",
        prompt: String(question.prompt || ""),
        options: Array.isArray(question.options) ? question.options : [],
        classification,
        page_candidate_count: pageCandidates.length,
        metadata_candidate_count: metadataCandidates.length,
        exact_locator_candidate_count: exactLocatorCandidates.length,
        candidates: metadataCandidates.map(row => ({
          import_id: Number(row.id),
          source_question_number: positiveInteger(row.source_question_number),
          status: row.status || "",
          published_question_id: row.published_question_id == null ? null : Number(row.published_question_id)
        })),
        answer_presence_verified: Boolean(answerIds),
        has_answer: answerIds ? answerIds.has(questionId) : null,
        safe_to_autolink: false
      };
    })
    .sort((a, b) => a.id - b.id);
}
