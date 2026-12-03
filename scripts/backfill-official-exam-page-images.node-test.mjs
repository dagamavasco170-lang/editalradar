import test from "node:test";
import assert from "node:assert/strict";
import { objectPath, sha256, isImportPageValid, isQuestionPageMatch, hasStorageObject, rollbackLinkedPairs, countLinkedPairs, validateApplyGuard, shouldLinkQuestionImage } from "./backfill-official-exam-page-images.mjs";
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

test("valida hash e página de importações publicadas e em quarentena sem depender de uma questão publicada", () => {
  const row = { status: "quarantined", source_document_sha256: "c".repeat(64), source_page: 8 };
  assert.equal(isImportPageValid(row), true);
  assert.equal(isImportPageValid({ ...row, source_document_sha256: "invalid" }), false);
  assert.equal(isImportPageValid({ ...row, source_page: 0 }), false);
  assert.equal(isImportPageValid({ ...row, source_page: 121 }), false);
});

test("detecta somente o nome exato do objeto determinístico no prefixo do hash", () => {
  const rows = [{ name: "page-0008.jpg" }, { name: "page-0009.jpg" }];
  assert.equal(hasStorageObject(rows, "c".repeat(64) + "/page-0008.jpg"), true);
  assert.equal(hasStorageObject(rows, "c".repeat(64) + "/page-0002.jpg"), false);
  assert.equal(hasStorageObject([], "c".repeat(64) + "/page-0008.jpg"), false);
});

test("vincula a imagem à questão em revisão quando importação em quarentena tem hash e página idênticos", () => {
  const hash = "d".repeat(64);
  const quarantinedImport = {
    status: "quarantined",
    source_document_sha256: hash,
    source_page: 7,
  };
  const manualReviewQuestion = {
    source_document_sha256: hash,
    source_page: 7,
  };
  assert.equal(shouldLinkQuestionImage(quarantinedImport, manualReviewQuestion), true);
  assert.equal(shouldLinkQuestionImage(quarantinedImport, { ...manualReviewQuestion, source_page: 8 }), false);
  assert.equal(shouldLinkQuestionImage({ ...quarantinedImport, status: "pending" }, manualReviewQuestion), false);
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
    { questionId: "q1", importId: "i1", object: "hash/page-0001.jpg", linked: true },
    { questionId: "q2", importId: "i2", object: "hash/page-0002.jpg", linked: true },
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
  const pairs = [{ questionId: "q9", importId: "i9", object: "h/page-0009.jpg", linked: true }];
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


test("rollback de importação não vinculada não gera falsa falha de compensação", async () => {
  const calls = [];
  const failures = await rollbackLinkedPairs([
    { questionId: null, importId: "not-linked-21", object: "hash/page-0021.jpg", linked: false }
  ], async path => {
    calls.push(path);
    return [];
  });
  assert.deepEqual(failures, []);
  assert.equal(calls.length, 0);
});

test("rollback parcial limpa a questão já vinculada sem tentar alterar importação ainda não confirmada", async () => {
  const calls = [];
  const failures = await rollbackLinkedPairs([
    { questionId: "published-22", importId: "import-22", object: "hash/page-0022.jpg", linked: false }
  ], async path => {
    calls.push(path);
    return [{ id: "mock" }];
  });
  assert.deepEqual(failures, []);
  assert.equal(calls.length, 1);
  assert.match(calls[0], /published-22/);
  assert.doesNotMatch(calls[0], /import-22/);
});

test("rollback de item em quarentena compensa somente a linha de importação", async () => {
  const calls = [];
  const failures = await rollbackLinkedPairs([
    { questionId: null, importId: "quarantined-17", object: "hash/page-0017.jpg", linked: true }
  ], async (path, options) => {
    calls.push({ path, options });
    return [{ id: "mock" }];
  });
  assert.deepEqual(failures, []);
  assert.equal(calls.length, 1);
  assert.match(calls[0].path, /quarantined-17/);
  assert.equal(calls[0].options.method, "PATCH");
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
