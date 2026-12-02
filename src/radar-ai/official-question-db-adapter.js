import { isEligibleOfficialQuestion } from "./official-question-context.js";

const RIGHTS_BASES = ["official_publication", "public_domain", "permission_granted", "cc_by", "cc_by_sa"];

function sameOptions(left, right) {
  if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) return false;
  return left.every((option, index) =>
    String(option?.id ?? "").trim().toLowerCase() === String(right[index]?.id ?? "").trim().toLowerCase()
    && String(option?.text ?? "") === String(right[index]?.text ?? "")
  );
}

function hasMatchingProvenance(question, review) {
  return question.source_document_sha256 === review.source_document_sha256
    && question.source_page === review.source_page
    && question.source_question_number === review.source_question_number
    && question.source_url === review.exam_pdf_url
    && question.source_fingerprint === review.fingerprint
    && /^[a-f0-9]{64}$/i.test(String(question.source_document_sha256 || ""));
}

function hasMachineApproval(question, review, answer, run) {
  const evidence = review.auto_validation_evidence;
  const checks = evidence?.checks;
  if (!evidence || !checks || !run) return false;
  return question.review_status === "auto_approved"
    && review.reviewed_by == null
    && review.auto_reviewed_at != null
    && Number(review.auto_validation_score) === 100
    && review.automation_run_id === run.id
    && run.mode === "publish"
    && ["completed", "partial"].includes(run.status)
    && review.rights_basis === "official_publication"
    && review.official_release_verified === true
    && review.rights_review_status === "accepted"
    && review.status === "published"
    && question.prompt === review.prompt
    && sameOptions(question.options, review.options)
    && String(answer.answer || "").trim().toLowerCase() === String(review.suggested_answer || "").trim().toLowerCase()
    && checks.completePrompt === true
    && checks.optionsValid === true
    && checks.answerKeyMatches === true
    && checks.parserTextOnly === true
    && checks.textSpacingValid === true
    && checks.noVisualDependency === true
    && evidence.answerKeyType === "official_final"
    && evidence.sourceHostValidated === true
    && evidence.proofUrl === review.exam_pdf_url
    && evidence.answerKeyUrl === review.gabarito_source_url
    && evidence.proofSha256 === review.source_document_sha256
    && evidence.answerKeySha256 === review.gabarito_document_sha256
    && Number(evidence.gabaritoCoverage) >= 1
    && /^[a-f0-9]{64}$/i.test(String(review.gabarito_document_sha256 || ""))
    && /^https:\/\//.test(String(review.gabarito_source_url || ""));
}

/**
 * Maps persisted official exam rows to the tutor's explicit verification contract.
 * Human approvals and machine approvals are separate paths with separate evidence.
 * Caller must load the linked import, answer, and (for machine approval) ingestion run.
 */
export function mapReviewedOfficialQuestion(question, importReview, answerRecord, automationRun = null) {
  if (!question || !importReview || !answerRecord) return null;
  const acceptedRights = importReview.rights_review_status === "accepted"
    && RIGHTS_BASES.includes(importReview.rights_basis);
  const linkedPublishedImport = importReview.status === "published"
    && importReview.published_question_id === question.id
    && question.published === true
    && question.origin === "exam_import";
  const officialRelease = importReview.rights_basis !== "official_publication"
    || importReview.official_release_verified === true;
  const provenance = hasMatchingProvenance(question, importReview);
  const contentMatches = question.prompt === importReview.prompt
    && sameOptions(question.options, importReview.options);
  const answerMatchesReview = String(answerRecord.answer ?? "").trim().toLowerCase()
    === String(importReview.suggested_answer ?? "").trim().toLowerCase();
  const adminApproved = linkedPublishedImport && question.review_status === "admin_approved"
    && importReview.reviewed_by != null && importReview.reviewed_at != null
    && contentMatches && answerMatchesReview;
  const machineApproved = linkedPublishedImport
    && hasMachineApproval(question, importReview, answerRecord, automationRun);
  const questionVerified = adminApproved || machineApproved;
  const record = {
    id: String(question.id),
    origin: question.origin,
    questionVerified,
    provenanceVerified: questionVerified && provenance,
    rightsReviewed: acceptedRights && officialRelease,
    sourceUrl: question.source_url,
    sourceDocumentHash: question.source_document_sha256,
    sourcePage: question.source_page,
    sourceQuestionNumber: question.source_question_number,
    discipline: question.discipline,
    topic: question.topic,
    board: question.board,
    examName: question.exam_name,
    examYear: question.exam_year,
    prompt: question.prompt,
    options: Array.isArray(question.options) ? question.options.map(option => option?.text ?? "") : [],
    answer: answerRecord.answer,
    explanation: answerRecord.explanation || question.explanation,
  };
  return isEligibleOfficialQuestion(record) ? record : null;
}
