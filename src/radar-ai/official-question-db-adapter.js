import { isEligibleOfficialQuestion } from "./official-question-context.js";

/**
 * Maps persisted official exam rows to the explicit verification contract.
 * Caller must load the import-review record separately and pass it here.
 * Published question records alone do not prove the rights/provenance review.
 */
export function mapReviewedOfficialQuestion(question, importReview, answerRecord) {
  if (!question || !importReview || !answerRecord) return null;
  const acceptedRights = importReview.rights_review_status === "accepted"
    && ["official_publication", "public_domain", "permission_granted", "cc_by", "cc_by_sa"].includes(importReview.rights_basis);
  const publishedReview = question.published === true
    && question.origin === "exam_import"
    && question.review_status === "admin_approved"
    && importReview.status === "published"
    && importReview.published_question_id === question.id;
  const officialRelease = importReview.rights_basis !== "official_publication"
    || importReview.official_release_verified === true;
  const record = {
    id: String(question.id),
    origin: question.origin,
    questionVerified: publishedReview,
    provenanceVerified: publishedReview
      && question.source_document_sha256 === importReview.source_document_sha256
      && question.source_page === importReview.source_page
      && question.source_question_number === importReview.source_question_number
      && question.source_url === importReview.exam_pdf_url
      && /^[a-f0-9]{64}$/i.test(String(question.source_document_sha256 || "")),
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
    options: Array.isArray(question.options) ? question.options.map(option => option?.text).filter(Boolean) : [],
    answer: answerRecord.answer,
    explanation: answerRecord.explanation || question.explanation,
  };
  return isEligibleOfficialQuestion(record) ? record : null;
}
