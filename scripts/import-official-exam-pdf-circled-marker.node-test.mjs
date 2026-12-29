import test from "node:test";
import assert from "node:assert/strict";
import { parseExamPages, sha256 } from "./import-official-exam-pdf.mjs";

const documentHash = sha256("circled-option-marker-regression");

test("reads bracketed OCR labels from normalized option markers", () => {
  const pages = [
    {
      page: 6,
      text: [
        "11. Assinale a opção correta sobre orçamento público.",
        "[A] Primeira alternativa oficial com conteúdo legível para validação.",
        "[B] Segunda alternativa oficial com conteúdo legível para validação.",
        "[C] Terceira alternativa oficial com conteúdo legível para validação.",
        "[D] Quarta alternativa oficial com conteúdo legível para validação.",
        "[E] Quinta alternativa oficial com conteúdo legível para validação.",
      ].join("\n"),
    },
  ];

  const questions = parseExamPages(pages, documentHash, {
    questionFormat: "multiple_choice",
  });

  assert.equal(questions.length, 1);
  assert.equal(
    questions[0].options.map((option) => option.id).join(""),
    "abcde",
  );
  assert.equal(questions[0].source_page, 6);
});
