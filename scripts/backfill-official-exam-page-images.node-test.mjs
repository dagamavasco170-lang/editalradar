import test from "node:test";
import assert from "node:assert/strict";
import { objectPath, sha256, isQuestionPageMatch, rollbackLinkedPairs, countLinkedPairs, validateApplyGuard } from "./backfill-official-exam-page-images.mjs";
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

test("rollback tenta import e questão para todos os pares, em ordem inversa", async () => {
  const calls = [];
  const pairs = [
    { questionId: "q1", importId: "i1", object: "hash/page-0001.jpg" },
    { questionId: "q2", importId: "i2", object: "hash/page-0002.jpg" },
  ];
  const failures = await rollbackLinkedPairs(pairs, async (path, options) => {
    calls.push({ path, options });
    return [{ id: "mock" }];
  });
  assert.deepEqual(failures, []);
  assert.equal(calls.length, 4);
  assert.match(calls[0].path, /i2/);
  assert.match(calls[1].path, /q2/);
  assert.match(calls[2].path, /i1/);
  assert.match(calls[3].path, /q1/);
  assert.ok(calls.every(call => call.options.method === "PATCH"));
});

test("rollback reporta falha de compensação e continua os demais vínculos", async () => {
  const calls = [];
  const pairs = [{ questionId: "q9", importId: "i9", object: "h/page-0009.jpg" }];
  const failures = await rollbackLinkedPairs(pairs, async (path) => {
    calls.push(path);
    if (path.includes("i9")) throw new Error("mock REST failure");
    return [{ id: "mock" }];
  });
  assert.equal(calls.length, 2);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].type, "import");
  assert.equal(failures[0].id, "i9");
  assert.match(failures[0].reason, /mock REST failure/);
});


test("contabiliza somente pares cuja importação foi efetivamente vinculada", () => {
  assert.equal(countLinkedPairs([
    { linked: true },
    { linked: false },
    {},
  ]), 1);
  assert.equal(countLinkedPairs([]), 0);
});

test("production apply requires both service-role credentials and explicit environment enablement", () => {
  assert.equal(validateApplyGuard({ apply: false }), true);
  assert.throws(() => validateApplyGuard({ apply: true, serviceRoleKey: "", enabled: "true" }), /SERVICE_ROLE_KEY/);
  assert.throws(() => validateApplyGuard({ apply: true, serviceRoleKey: "secret", enabled: "" }), /EXAM_IMAGE_BACKFILL_APPLY_ENABLED/);
  assert.equal(validateApplyGuard({ apply: true, serviceRoleKey: "secret", enabled: "true" }), true);
});
