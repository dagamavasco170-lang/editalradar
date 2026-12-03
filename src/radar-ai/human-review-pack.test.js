import { describe, expect, it } from "vitest";
import { buildHumanReviewPack, selectHumanReviewCandidates } from "./human-review-pack.js";

function row(id, examName = "Concurso A") {
  return {
    id,
    published_question_id: id,
    board: "FGV",
    exam_name: examName,
    exam_year: 2025,
    discipline: "Direito",
    topic: "Administração Pública",
    difficulty: "Intermediária",
    role_name: "Analista",
    source_url: "https://banca.example/prova",
    exam_pdf_url: "https://banca.example/prova.pdf",
    gabarito_source_url: "https://banca.example/gabarito.pdf",
    gabarito_document_sha256: "b".repeat(64),
    source_document_sha256: "a".repeat(64),
    source_page: id + 1,
    source_question_number: id,
    prompt: "Enunciado oficial integral da questão de concurso.",
    options: [
      { id: "a", text: "Alternativa A integral." },
      { id: "b", text: "Alternativa B integral." },
      { id: "c", text: "Alternativa C integral." },
      { id: "d", text: "Alternativa D integral." },
    ],
    suggested_answer: "b",
    rights_basis: "official_publication",
    official_release_verified: true,
    rights_review_status: "accepted",
    status: "published",
    source_page_image_path: null,
  };
}

describe("human review pack", () => {
  it("selects a reproducible sample balanced across exams", () => {
    const rows = [
      row(1, "Concurso A"), row(2, "Concurso A"), row(3, "Concurso A"),
      row(4, "Concurso B"), row(5, "Concurso B"),
    ];
    const first = selectHumanReviewCandidates(rows, [], { limit: 4, seed: "fixed" });
    const second = selectHumanReviewCandidates(rows, [], { limit: 4, seed: "fixed" });
    expect(first.map(item => item.id)).toEqual(second.map(item => item.id));
    expect(first.filter(item => item.exam_name === "Concurso A")).toHaveLength(2);
    expect(first.filter(item => item.exam_name === "Concurso B")).toHaveLength(2);
  });

  it("excludes questions already used by the training dataset", () => {
    const selected = selectHumanReviewCandidates([row(1), row(2)], [1], { limit: 10 });
    expect(selected.map(item => item.id)).toEqual([2]);
  });

  it("rejects quarantined, unverified, incomplete, or malformed source records", () => {
    const bad = [
      { ...row(1), status: "quarantined" },
      { ...row(2), official_release_verified: false },
      { ...row(3), rights_review_status: "not_reviewed" },
      { ...row(4), source_document_sha256: "bad" },
      { ...row(5), suggested_answer: null },
      { ...row(6), prompt: "curto" },
      { ...row(7), gabarito_document_sha256: "bad" },
    ];
    expect(selectHumanReviewCandidates(bad)).toHaveLength(0);
  });

  it("deduplicates by source document, page, and original question number", () => {
    const duplicate = { ...row(2), id: 9, published_question_id: 9, source_page: row(1).source_page, source_question_number: row(1).source_question_number };
    expect(selectHumanReviewCandidates([row(1), duplicate], [], { limit: 10 })).toHaveLength(1);
  });

  it("preserves official wording and creates empty independent review forms", () => {
    const source = row(1);
    const pack = buildHumanReviewPack([source], [], { seed: "fixture", limit: 1 });
    expect(pack.cases[0].question.prompt).toBe(source.prompt);
    expect(pack.cases[0].question.options).toEqual(source.options);
    expect(pack.cases[0].goldAnswerKey.answer).toBe("b");
    expect(pack.cases[0].reviewers[0].assessment.answerKeyCorrect).toBeNull();
    expect(pack.cases[0].reviewers[1].assessment.distractorsValid).toBeNull();
    expect(pack.cases[0].tutorResponse).toBeNull();
    expect(pack.cases[0].split).toBe("test");
  });

  it("rejects a suggested answer that is not present among the alternatives", () => {
    expect(selectHumanReviewCandidates([{ ...row(1), suggested_answer: "f" }])).toHaveLength(0);
  });

  it("rejects duplicate alternative identifiers case-insensitively", () => {
    expect(selectHumanReviewCandidates([{
      ...row(1),
      options: [
        { id: "a", text: "Alternativa A." },
        { id: "A", text: "Alternativa A duplicada." },
      ],
    }])).toHaveLength(0);
  });

  it("includes a reproducible digest bound to the exact source and question", () => {
    const pack = buildHumanReviewPack([row(1)], [], { limit: 1 });
    const item = pack.cases[0];
    expect(item.sourceSnapshot).toEqual({ source: item.source, question: item.question });
    expect(item.sourceSnapshotSha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("rejects unsafe limits and invalid inputs", () => {
    expect(() => selectHumanReviewCandidates(null)).toThrow(/arrays/);
    expect(() => selectHumanReviewCandidates([], [], { limit: 101 })).toThrow(/limit/);
  });
});
