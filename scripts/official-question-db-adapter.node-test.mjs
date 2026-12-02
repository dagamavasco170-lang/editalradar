import test from "node:test";
import assert from "node:assert/strict";
import { mapReviewedOfficialQuestion } from "../src/radar-ai/official-question-db-adapter.js";

const question = {
  id: 501, origin: "exam_import", published: true, review_status: "admin_approved",
  source_url: "https://org.example/prova.pdf", source_document_sha256: "b".repeat(64), source_page: 3, source_question_number: 17,
  source_fingerprint: "f".repeat(64),
  discipline: "Português", topic: "Crase", board: "Banca X", exam_name: "Concurso Y", exam_year: 2025,
  prompt: "Assinale a alternativa correta em relação ao uso da crase.",
  options: [{id:"a",text:"A alternativa A."},{id:"b",text:"A alternativa B."}], explanation: ""
};
const importReview = {
  status: "published", rights_review_status: "accepted", rights_basis: "official_publication", official_release_verified: true,
  published_question_id: 501, source_document_sha256: "b".repeat(64), source_page: 3, source_question_number: 17,
  source_url: question.source_url, exam_pdf_url: question.source_url, fingerprint: question.source_fingerprint,
  prompt: question.prompt, options: question.options, suggested_answer: "a",
  reviewed_by: "admin-user", reviewed_at: "2026-12-01T12:00:00Z"
};
const answer = { answer: "a", explanation: "A crase está indicada conforme a regra aplicável." };
const automatedReview = {
  ...importReview,
  reviewed_by: null,
  reviewed_at: "2026-12-01T12:00:00Z",
  auto_reviewed_at: "2026-12-01T12:00:00Z",
  auto_validation_score: 100,
  automation_run_id: "run-1",
  gabarito_source_url: "https://org.example/gabarito.pdf",
  gabarito_document_sha256: "c".repeat(64),
  auto_validation_evidence: {
    answerKeyType: "official_final",
    sourceHostValidated: true,
    proofUrl: question.source_url,
    answerKeyUrl: "https://org.example/gabarito.pdf",
    proofSha256: "b".repeat(64),
    answerKeySha256: "c".repeat(64),
    gabaritoCoverage: 1,
    checks: {
      completePrompt: true, optionsValid: true, answerKeyMatches: true,
      parserTextOnly: true, textSpacingValid: true, noVisualDependency: true
    }
  }
};
const run = { id: "run-1", mode: "publish", status: "completed" };

test("maps a published, administratively reviewed import with matching provenance", () => {
  const mapped = mapReviewedOfficialQuestion(question, importReview, answer);
  assert.ok(mapped);
  assert.equal(mapped.rightsReviewed, true);
  assert.equal(mapped.provenanceVerified, true);
  assert.equal(mapped.answer, "a");
});

test("rejects human approval when published text, alternatives, or answer key differ from reviewed import", () => {
  assert.equal(mapReviewedOfficialQuestion({...question, prompt:"Texto alterado"}, importReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion({...question, options:[...question.options].reverse()}, importReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion(question, importReview, {...answer, answer:"b"}), null);
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, suggested_answer:"b"}, answer), null);
});

test("maps a machine-reviewed import only with the complete automation audit contract", () => {
  const mapped = mapReviewedOfficialQuestion({...question, review_status:"auto_approved"}, automatedReview, answer, run);
  assert.ok(mapped);
  assert.equal(mapped.questionVerified, true);
  assert.equal(mapped.provenanceVerified, true);
});

test("rejects machine approval without run, completed publish run, or score 100", () => {
  const autoQuestion = {...question, review_status:"auto_approved"};
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, automatedReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, automatedReview, answer, {...run, mode:"stage"}), null);
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, automatedReview, answer, {...run, status:"running"}), null);
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, {...automatedReview, auto_validation_score:99}, answer, run), null);
});

test("rejects machine approval when any deterministic evidence is missing or false", () => {
  const autoQuestion = {...question, review_status:"auto_approved"};
  for (const [key, value] of [
    ["completePrompt", false], ["optionsValid", false], ["answerKeyMatches", false],
    ["parserTextOnly", false], ["textSpacingValid", false], ["noVisualDependency", false]
  ]) {
    const evidence = {...automatedReview.auto_validation_evidence,
      checks: {...automatedReview.auto_validation_evidence.checks, [key]:value}};
    assert.equal(mapReviewedOfficialQuestion(autoQuestion, {...automatedReview, auto_validation_evidence:evidence}, answer, run), null);
  }
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, {...automatedReview, auto_validation_evidence:{...automatedReview.auto_validation_evidence, answerKeyType:"draft"}}, answer, run), null);
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, {...automatedReview, auto_validation_evidence:{...automatedReview.auto_validation_evidence, gabaritoCoverage:0.9}}, answer, run), null);
});

test("rejects machine approval when the published question differs from the reviewed import", () => {
  const autoQuestion = {...question, review_status:"auto_approved"};
  assert.equal(mapReviewedOfficialQuestion({...autoQuestion, prompt:"Texto divergente"}, automatedReview, answer, run), null);
  assert.equal(mapReviewedOfficialQuestion({...autoQuestion, options:[...question.options].reverse()}, automatedReview, answer, run), null);
  assert.equal(mapReviewedOfficialQuestion(autoQuestion, {...automatedReview, suggested_answer:"b"}, answer, run), null);
});

test("rejects if rights, publication links, or provenance differ", () => {
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, rights_review_status:"not_reviewed"}, answer), null);
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, published_question_id:999}, answer), null);
  assert.equal(mapReviewedOfficialQuestion({...question, source_page:8}, importReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion({...question, origin:"ai_generated"}, importReview, answer), null);
  assert.equal(mapReviewedOfficialQuestion(question, {...importReview, official_release_verified:false}, answer), null);
  assert.equal(mapReviewedOfficialQuestion(question, importReview, null), null);
});
