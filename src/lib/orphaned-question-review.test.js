import { describe, expect, it } from "vitest";
import { buildOrphanedQuestionReviewRows } from "./orphaned-question-review.js";

const hash = "a".repeat(64);
const question = {
  id: 701, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
  discipline: "Direito", topic: "Tema", source_document_sha256: hash,
  source_page: 12, source_question_number: 34, source_fingerprint: "f".repeat(64),
  prompt: "Enunciado literal para conferência no PDF oficial.",
  options: [{ id: "a", text: "Alternativa A" }, { id: "b", text: "Alternativa B" }]
};

describe("fila somente leitura de questões oficiais órfãs", () => {
  it("localiza uma candidata única por página e metadados, sem associar automaticamente", () => {
    const rows = buildOrphanedQuestionReviewRows([question], [{
      id: 81, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
      source_document_sha256: hash, source_page: 12, source_question_number: 35,
      fingerprint: "e".repeat(64), status: "quarantined"
    }], new Set());
    expect(rows).toHaveLength(1);
    expect(rows[0].classification).toBe("unique_page_metadata_candidate_requires_pdf_review");
    expect(rows[0].exact_locator_candidate_count).toBe(0);
    expect(rows[0].safe_to_autolink).toBe(false);
    expect(rows[0].has_answer).toBe(false);
    expect(rows[0].answer_presence_verified).toBe(true);
  });

  it("mantém ambígua uma página com várias importações", () => {
    const imports = [33, 35].map((number, index) => ({
      id: index + 1, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
      source_document_sha256: hash, source_page: 12, source_question_number: number,
      fingerprint: String(index + 1).repeat(64), status: "quarantined"
    }));
    const rows = buildOrphanedQuestionReviewRows([question], imports, new Set([701]));
    expect(rows[0].classification).toBe("ambiguous_page_metadata_candidates");
    expect(rows[0].metadata_candidate_count).toBe(2);
    expect(rows[0].has_answer).toBe(true);
    expect(rows[0].safe_to_autolink).toBe(false);
  });

  it("não converte locadores ausentes para zero", () => {
    const incomplete = { ...question, source_question_number: null };
    const imports = [{
      id: 92, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
      source_document_sha256: hash, source_page: 12, source_question_number: null,
      fingerprint: "9".repeat(64), status: "quarantined"
    }];
    const rows = buildOrphanedQuestionReviewRows([incomplete], imports, null);
    expect(rows[0].source_question_number).toBe(null);
    expect(rows[0].exact_locator_candidate_count).toBe(0);
    expect(rows[0].has_answer).toBe(null);
    expect(rows[0].answer_presence_verified).toBe(false);
    expect(rows[0].safe_to_autolink).toBe(false);
  });

  it("exclui apenas registros com fingerprint já presente e ordena a fila por ID", () => {
    const imported = { ...question, id: 700, source_fingerprint: "0".repeat(64) };
    const rows = buildOrphanedQuestionReviewRows([question, imported], [{
      id: 9, fingerprint: "0".repeat(64)
    }], new Set());
    expect(rows.map(row => row.id)).toEqual([701]);
  });

  it("não usa importação de outra página como candidata", () => {
    const rows = buildOrphanedQuestionReviewRows([question], [{
      id: 93, board: "FGV", exam_name: "Concurso A", exam_year: 2025,
      source_document_sha256: hash, source_page: 13, source_question_number: 34,
      fingerprint: "7".repeat(64), status: "quarantined"
    }], new Set());
    expect(rows[0].classification).toBe("no_document_page_candidate");
    expect(rows[0].page_candidate_count).toBe(0);
  });
});
