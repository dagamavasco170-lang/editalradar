import test from "node:test";
import assert from "node:assert/strict";
import { buildOrphanAudit, classifyOrphan } from "./audit-official-question-import-orphans.mjs";

const hash = "a".repeat(64);
const orphan = {
  id: 701, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
  source_document_sha256: hash, source_page: 12, source_question_number: 34,
  source_fingerprint: "f".repeat(64)
};

test("classifica candidata única por hash, página e metadados sem autolink", () => {
  const imports = [{
    id: 81, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
    source_document_sha256: hash, source_page: 12, source_question_number: 35,
    fingerprint: "e".repeat(64), status: "quarantined", published_question_id: null
  }];
  const result = classifyOrphan(orphan, imports, new Set());
  assert.equal(result.classification, "unique_page_metadata_candidate_requires_pdf_review");
  assert.equal(result.pageCandidateCount, 1);
  assert.equal(result.exactLocatorCandidateCount, 0);
  assert.equal(result.safeToAutolink, false);
});

test("mantém ambígua uma página que contém várias importações", () => {
  const imports = [1, 2].map(id => ({
    id, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
    source_document_sha256: hash, source_page: 12, source_question_number: id === 1 ? 33 : 35,
    fingerprint: String(id).repeat(64), status: "quarantined"
  }));
  const result = classifyOrphan(orphan, imports, new Set([701]));
  assert.equal(result.classification, "ambiguous_page_metadata_candidates");
  assert.equal(result.metadataCandidateCount, 2);
  assert.equal(result.hasAnswer, true);
  assert.equal(result.safeToAutolink, false);
});

test("usa fingerprint antes da comparação por página", () => {
  const imports = [{
    id: 90, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
    source_document_sha256: hash, source_page: 12, source_question_number: 34,
    fingerprint: "f".repeat(64), status: "quarantined"
  }];
  const result = classifyOrphan(orphan, imports, new Set());
  assert.equal(result.classification, "fingerprint_candidate");
  assert.deepEqual(result.fingerprintCandidateImportIds, [90]);
});

test("resume órfãos e não cria associações automáticas", () => {
  const report = buildOrphanAudit([orphan], [{
    id: 91, board: "FGV", exam_name: "Concurso B", exam_year: 2025,
    source_document_sha256: hash, source_page: 12, source_question_number: 34,
    fingerprint: "e".repeat(64), status: "quarantined"
  }], []);
  assert.equal(report.summary.orphanCount, 1);
  assert.equal(report.summary.missingAnswer, 1);
  assert.equal(report.summary.safeAutomaticAssociations, 0);
});
