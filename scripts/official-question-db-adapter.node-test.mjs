import test from "node:test";
import assert from "node:assert/strict";
import { mapReviewedOfficialQuestion } from "../src/radar-ai/official-question-db-adapter.js";

const question = {
  id: 501, origin: "exam_import", published: true, review_status: "admin_approved",
  source_url: "https://org.example/prova.pdf", source_document_sha256: "b".repeat(64), source_page: 3, source_question_number: 17,
  discipline: "Português", topic: "Crase", board: "Banca X", exam_name: "Concurso Y", exam_year: 2025,
  prompt: "Assinale a alternativa correta em relação ao uso da crase.", options: [{id:"a",text:"A alternativa A."},{id:"b",text:"A alternativa B."}], explanation: ""
};
const importReview = {
  status: "published", rights_review_status: "accepted", rights_basis: "official_publication", official_release_verified: true,
  published_question_id: 501, source_document_sha256: "b".repeat(64), source_page: 3, source_question_number: 17, exam_pdf_url: question.source_url
};
const answer = { answer: "a", explanation: "A crase está indicada conforme a regra aplicável." };

test("maps a published, administratively reviewed import with matching provenance", () => {
  const mapped = mapReviewedOfficialQuestion(question, importReview, answer);
  assert.ok(mapped);
  assert.equal(mapped.rightsReviewed, true);
  assert.equal(mapped.provenanceVerified, true);
  assert.equal(mapped.answer, "a");
});

test("rejects automatic approval: published status does not replace admin approval", () => {
  assert.equal(mapReviewedOfficialQuestion({...question, review_status:"auto_approved"}, importReview, answer), null);
});

test("rejects if review not accepted or publication links differ", () => {
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, rights_review_status:"not_reviewed"}, answer), null);
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, published_question_id:999}, answer), null);
  assert.equal(mapReviewedOfficialQuestion({...question, source_page:8}, importReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion({...question, origin:"ai_generated"}, importReview, answer), null);
});

test("requires official-release verification for official-publication rights basis", () => {
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, official_release_verified:false}, answer), null);
});

test("rejects missing answer record", () => {
  assert.equal(mapReviewedOfficialQuestion(question, importReview, null), null);
});
