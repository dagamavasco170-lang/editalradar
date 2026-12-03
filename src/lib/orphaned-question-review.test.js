import { describe, expect, it } from "vitest";
import { buildOrphanedQuestionReviewRows, buildQuestionManifestDriftRows } from "./orphaned-question-review.js";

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


describe("auditoria somente leitura de divergência entre questão e manifesto", () => {
  const importedQuestion = {
    ...question,
    id: 702,
    published: false,
    review_status: "manual_review",
    updated_at: "2026-11-30T10:00:00Z"
  };
  const quarantinedManifest = {
    id: 82,
    board: "FGV",
    exam_name: "Concurso A",
    exam_year: 2025,
    source_document_sha256: hash,
    source_page: 12,
    source_question_number: 34,
    fingerprint: "f".repeat(64),
    status: "quarantined",
    exam_pdf_url: "https://conhecimento.fgv.br/prova.pdf",
    prompt: "Enunciado reextraído; precisa ser comparado com o PDF.",
    options: [{ text: "Alternativa B", id: "b" }, { id: "a", text: "Alternativa A" }],
    updated_at: "2026-12-02T10:00:00Z"
  };

  it("exibe as duas versões e sinaliza divergência sem escolher nem sobrescrever", () => {
    const rows = buildQuestionManifestDriftRows(
      [importedQuestion],
      [quarantinedManifest]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: 702,
      import_id: 82,
      prompt_diff: true,
      options_diff: true,
      classification: "prompt_and_options_differ",
      question_prompt: question.prompt,
      manifest_prompt: quarantinedManifest.prompt,
      manifest_status: "quarantined",
      safe_to_overwrite: false,
      source_page: 12
    });
    expect(rows[0].question_options).toEqual(question.options);
    expect(rows[0].manifest_options).toEqual(quarantinedManifest.options);
    expect(rows[0].question_updated_at).toBe(importedQuestion.updated_at);
    expect(rows[0].manifest_updated_at).toBe(quarantinedManifest.updated_at);
  });

  it("compara objetos JSON sem depender da ordem das chaves, mas preserva a ordem das alternativas", () => {
    const sameOptionsQuestion = {
      ...importedQuestion,
      options: [{ id: "a", text: "Alternativa A" }, { text: "Alternativa B", id: "b" }]
    };
    const reorderedKeysManifest = {
      ...quarantinedManifest,
      prompt: sameOptionsQuestion.prompt,
      options: [{ text: "Alternativa A", id: "a" }, { id: "b", text: "Alternativa B" }]
    };
    expect(buildQuestionManifestDriftRows([sameOptionsQuestion], [reorderedKeysManifest]))
      .toHaveLength(0);

    const changedOrder = {
      ...reorderedKeysManifest,
      options: [...reorderedKeysManifest.options].reverse()
    };
    const rows = buildQuestionManifestDriftRows([sameOptionsQuestion], [changedOrder]);
    expect(rows).toHaveLength(1);
    expect(rows[0].prompt_diff).toBe(false);
    expect(rows[0].options_diff).toBe(true);
    expect(rows[0].classification).toBe("options_differ");
  });

  it("ignora manifestos publicados e pares em que o conteúdo coincide", () => {
    const exactManifest = {
      ...quarantinedManifest,
      prompt: importedQuestion.prompt,
      options: importedQuestion.options
    };
    expect(buildQuestionManifestDriftRows([importedQuestion], [
      { ...exactManifest, status: "published" }
    ])).toHaveLength(0);
    expect(buildQuestionManifestDriftRows([importedQuestion], [exactManifest])).toHaveLength(0);
  });

  it("não escolhe automaticamente quando há fingerprint duplicado", () => {
    const duplicate = { ...quarantinedManifest, id: 83 };
    expect(buildQuestionManifestDriftRows(
      [importedQuestion],
      [quarantinedManifest, duplicate]
    )).toHaveLength(0);
  });

  it("exige identidade exata por hash, página, número e metadados antes de comparar texto", () => {
    const mismatches = [
      { ...quarantinedManifest, source_document_sha256: "b".repeat(64) },
      { ...quarantinedManifest, source_page: 13 },
      { ...quarantinedManifest, source_question_number: 35 },
      { ...quarantinedManifest, exam_name: "Outro concurso" },
      { ...quarantinedManifest, board: "Outra banca" },
      { ...quarantinedManifest, exam_year: 2024 }
    ];
    for (const candidate of mismatches) {
      expect(buildQuestionManifestDriftRows([importedQuestion], [candidate])).toHaveLength(0);
    }
    expect(buildQuestionManifestDriftRows(
      [{ ...importedQuestion, published: true }],
      [quarantinedManifest]
    )).toHaveLength(0);
  });

  it("ignora fingerprint inválido e identificadores inválidos", () => {
    expect(buildQuestionManifestDriftRows(
      [{ ...importedQuestion, source_fingerprint: "not-a-hash" }],
      [quarantinedManifest]
    )).toHaveLength(0);
    expect(buildQuestionManifestDriftRows(
      [{ ...importedQuestion, id: 0 }],
      [quarantinedManifest]
    )).toHaveLength(0);
  });
});
