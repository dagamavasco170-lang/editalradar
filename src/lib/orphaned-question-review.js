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

function canonicalJson(value) {
  if (Array.isArray(value)) return "[" + value.map(canonicalJson).join(",") + "]";
  if (value && typeof value === "object") {
    return "{" + Object.keys(value).sort().map(key =>
      JSON.stringify(key) + ":" + canonicalJson(value[key])
    ).join(",") + "}";
  }
  const serialized = JSON.stringify(value);
  return serialized === undefined ? "null" : serialized;
}

export function buildQuestionManifestDriftRows(questions, imports) {
  const rows = Array.isArray(questions) ? questions : [];
  const importRows = Array.isArray(imports) ? imports : [];
  const byFingerprint = new Map();

  for (const item of importRows) {
    if (item?.status !== "quarantined") continue;
    const fingerprint = String(item?.fingerprint || "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) continue;
    const group = byFingerprint.get(fingerprint) || [];
    group.push(item);
    byFingerprint.set(fingerprint, group);
  }

  const driftRows = [];
  for (const question of rows) {
    if (question?.published !== false || question?.review_status !== "manual_review") continue;
    const fingerprint = String(question?.source_fingerprint || "").trim().toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(fingerprint)) continue;
    const candidates = byFingerprint.get(fingerprint) || [];
    // A duplicate fingerprint is not a safe one-to-one comparison.
    if (candidates.length !== 1) continue;

    const manifest = candidates[0];
    const questionHash = String(question?.source_document_sha256 || "").trim().toLowerCase();
    const manifestHash = String(manifest?.source_document_sha256 || "").trim().toLowerCase();
    const questionPage = positiveInteger(question?.source_page);
    const manifestPage = positiveInteger(manifest?.source_page);
    const questionNumber = positiveInteger(question?.source_question_number);
    const manifestQuestionNumber = positiveInteger(manifest?.source_question_number);
    const questionYear = positiveInteger(question?.exam_year);
    const manifestYear = positiveInteger(manifest?.exam_year);
    const identityMatches = /^[a-f0-9]{64}$/.test(questionHash)
      && questionHash === manifestHash
      && questionPage !== null && questionPage === manifestPage
      && questionNumber !== null && questionNumber === manifestQuestionNumber
      && String(question?.board || "").trim() === String(manifest?.board || "").trim()
      && String(question?.exam_name || "").trim() === String(manifest?.exam_name || "").trim()
      && questionYear !== null && questionYear === manifestYear;
    if (!identityMatches) continue;

    const questionPrompt = String(question?.prompt ?? "");
    const manifestPrompt = String(manifest?.prompt ?? "");
    const questionOptions = Array.isArray(question?.options) ? question.options : [];
    const manifestOptions = Array.isArray(manifest?.options) ? manifest.options : [];
    const promptDiff = questionPrompt !== manifestPrompt;
    const optionsDiff = canonicalJson(questionOptions) !== canonicalJson(manifestOptions);
    if (!promptDiff && !optionsDiff) continue;

    const questionId = positiveInteger(question?.id);
    const importId = positiveInteger(manifest?.id);
    if (questionId === null || importId === null) continue;

    const hash = questionHash;
    const page = questionPage;
    const classification = promptDiff && optionsDiff
      ? "prompt_and_options_differ"
      : promptDiff ? "prompt_differs" : "options_differ";

    driftRows.push({
      id: questionId,
      import_id: importId,
      board: String(question?.board || manifest?.board || ""),
      exam_name: String(question?.exam_name || manifest?.exam_name || ""),
      exam_year: positiveInteger(question?.exam_year ?? manifest?.exam_year),
      source_document_sha256: hash,
      source_page: page,
      source_question_number: positiveInteger(question?.source_question_number),
      source_fingerprint: fingerprint,
      source_url: String(manifest?.exam_pdf_url || question?.source_url || ""),
      question_prompt: questionPrompt,
      manifest_prompt: manifestPrompt,
      question_options: questionOptions,
      manifest_options: manifestOptions,
      prompt_diff: promptDiff,
      options_diff: optionsDiff,
      classification,
      question_updated_at: question?.updated_at || null,
      manifest_updated_at: manifest?.updated_at || null,
      manifest_status: String(manifest?.status || ""),
      safe_to_overwrite: false
    });
  }

  return driftRows.sort((a, b) => a.id - b.id);
}
