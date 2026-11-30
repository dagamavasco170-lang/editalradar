import test from "node:test";
import assert from "node:assert/strict";
import { objectPath, sha256, isQuestionPageMatch } from "./backfill-official-exam-page-images.mjs";
import { normalizeSupabaseProjectUrl } from "./automatic-official-exam-ingestion.mjs";

test("gera caminhos estáveis para hash e página", () => {
  assert.equal(objectPath("a".repeat(64), 2), "a".repeat(64) + "/page-0002.jpg");
});

test("rejeita hash e página inválidos", () => {
  assert.throws(() => objectPath("bad", 1));
  assert.throws(() => objectPath("a".repeat(64), 0));
  assert.throws(() => objectPath("a".repeat(64), 121));
});

test("hash sha256 é determinístico", () => {
  assert.equal(sha256(Buffer.from("pdf")), sha256(Buffer.from("pdf")));
});

test("só associa imagem quando hash do documento e página coincidem", () => {
  const hash = "a".repeat(64);
  const row = { published_question_id: "q1", source_document_sha256: hash, source_page: 12, exam_pdf_url: "https://example.test/prova.pdf" };
  const question = { source_document_sha256: hash, source_page: 12 };
  assert.equal(isQuestionPageMatch(row, question), true);
  assert.equal(isQuestionPageMatch(row, { ...question, source_page: 13 }), false);
  assert.equal(isQuestionPageMatch(row, { ...question, source_document_sha256: "b".repeat(64) }), false);
  assert.equal(isQuestionPageMatch(row, null), false);
  assert.equal(isQuestionPageMatch({ ...row, source_document_sha256: "invalid" }, question), false);
  assert.equal(isQuestionPageMatch({ ...row, source_page: 121 }, { ...question, source_page: 121 }), false);
});

test("normaliza e restringe o destino REST a um projeto Supabase HTTPS", () => {
  assert.equal(normalizeSupabaseProjectUrl("https://xrdtqbatynoofkjtjgeq.supabase.co/"), "https://xrdtqbatynoofkjtjgeq.supabase.co");
  assert.equal(normalizeSupabaseProjectUrl("https://evil.example"), "");
  assert.equal(normalizeSupabaseProjectUrl("http://xrdtqbatynoofkjtjgeq.supabase.co"), "");
  assert.equal(normalizeSupabaseProjectUrl("https://user:pass@xrdtqbatynoofkjtjgeq.supabase.co"), "");
  assert.equal(normalizeSupabaseProjectUrl("https://xrdtqbatynoofkjtjgeq.supabase.co/path"), "");
});
