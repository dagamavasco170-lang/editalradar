import test from "node:test";
import assert from "node:assert/strict";
import {
  parseExamPages,
  reconstructTesseractTextWithCircledMarkers,
  sha256,
} from "./import-official-exam-pdf.mjs";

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

test(
  "rebuilds two-column order using verified marker glyphs",
  () => {
    const header = [
      "level",
      "page_num",
      "block_num",
      "par_num",
      "line_num",
      "word_num",
      "left",
      "top",
      "width",
      "height",
      "conf",
      "text",
    ].join("\t");
    const rows = [header];
    let wordNumber = 1;
    const addWord = (left, top, width, height, text) => {
      rows.push(
        [
          "5",
          "1",
          "1",
          "1",
          "1",
          String(wordNumber++),
          String(left),
          String(top),
          String(width),
          String(height),
          "92",
          text,
        ].join("\t"),
      );
    };
    const addWords = (left, top, words) => {
      let x = left;
      for (const word of words) {
        const width = Math.max(12, word.length * 8);
        addWord(x, top, width, 22, word);
        x += width + 5;
      }
    };
    const addQuestion = (left, number, title, markerX) => {
      addWords(left, 100, ["QUESTÃO", String(number), ...title.split(" ")]);
      const optionTexts = [
        "Primeira alternativa com conteúdo textual suficiente.",
        "Segunda alternativa com conteúdo textual suficiente.",
        "Terceira alternativa com conteúdo textual suficiente.",
        "Quarta alternativa com conteúdo textual suficiente.",
        "Quinta alternativa com conteúdo textual suficiente.",
      ];
      for (let index = 0; index < 5; index += 1) {
        const top = 140 + index * 30;
        // Simulates the OCR symbol overlapping the printed circular glyph.
        addWord(markerX, top, 22, 22, "©");
        addWords(markerX + 30, top, optionTexts[index].split(" "));
      }
    };

    addQuestion(80, 1, "Assinale a opção correta no caso concreto.", 80);
    addQuestion(590, 2, "Assinale a alternativa correta sobre o tema.", 590);
    const markers = [];
    for (const left of [80, 590]) {
      for (let index = 0; index < 5; index += 1) {
        markers.push({
          left,
          top: 140 + index * 30,
          width: 22,
          height: 22,
          label: "ABCDE"[index],
        });
      }
    }

    const reconstructed = reconstructTesseractTextWithCircledMarkers(
      rows.join("\n"),
      markers,
    );
    assert.equal(reconstructed.recognizedMarkerCount, 10);
    assert.equal(reconstructed.layoutSplit, true);
    assert.match(reconstructed.text, /QUESTÃO 1/);
    assert.match(reconstructed.text, /\[A\] Primeira alternativa/);
    assert.match(reconstructed.text, /\[E\] Quinta alternativa/);
    assert.ok(
      reconstructed.text.indexOf("QUESTÃO 1") <
        reconstructed.text.indexOf("QUESTÃO 2"),
      "the left column must remain before the right column",
    );
    assert.equal((reconstructed.text.match(/©/gu) || []).length, 0);

    const questions = parseExamPages(
      [{ page: 6, text: reconstructed.text }],
      documentHash,
      { questionFormat: "multiple_choice" },
    );
    assert.deepEqual(
      questions.map((question) => question.source_question_number),
      [1, 2],
    );
    assert.deepEqual(
      questions[0].options.map((option) => option.id),
      ["a", "b", "c", "d", "e"],
    );
    assert.deepEqual(
      questions[1].options.map((option) => option.id),
      ["a", "b", "c", "d", "e"],
    );
  },
);

test(
  "filters marker lanes by image geometry and removes OCR artifacts",
  () => {
    const header = [
      "level",
      "page_num",
      "block_num",
      "par_num",
      "line_num",
      "word_num",
      "left",
      "top",
      "width",
      "height",
      "conf",
      "text",
    ].join("\t");
    const rows = [header];
    let wordNumber = 1;
    const addWord = (left, top, width, height, text) => {
      rows.push(
        [
          "5",
          "1",
          "1",
          "1",
          "1",
          String(wordNumber++),
          String(left),
          String(top),
          String(width),
          String(height),
          "92",
          text,
        ].join("\t"),
      );
    };
    const addWords = (left, top, words) => {
      let x = left;
      for (const word of words) {
        const width = Math.max(12, word.length * 8);
        addWord(x, top, width, 22, word);
        x += width + 5;
      }
    };
    const addQuestion = (left, number, title, markerX) => {
      addWords(left, 100, ["QUESTAO", String(number), ...title.split(" ")]);
      const optionTexts = [
        "Primeira alternativa com conteúdo textual suficiente.",
        "Segunda alternativa com conteúdo textual suficiente.",
        "Terceira alternativa com conteúdo textual suficiente.",
        "Quarta alternativa com conteúdo textual suficiente.",
        "Quinta alternativa com conteúdo textual suficiente.",
      ];
      for (let index = 0; index < 5; index += 1) {
        const top = 150 + index * 45;
        addWord(markerX, top, 22, 22, "©");
        addWords(markerX + 30, top, optionTexts[index].split(" "));
      }
    };

    addQuestion(80, 11, "Assinale a opção correta no caso concreto.", 80);
    addQuestion(590, 22, "Assinale a alternativa correta sobre o tema.", 590);
    // OCR merges aligned circles and divider marks into false tokens.
    addWord(80, 145, 20, 205, "90008");
    addWord(590, 145, 20, 205, "VOO");
    // A single O-shaped OCR token may cover a verified circular A marker.
    addWord(75, 148, 43, 40, "O");
    // Thin separators are misread as question number 1 by Tesseract.
    addWord(560, 390, 4, 15, "1");
    addWord(1080, 390, 4, 15, "1");
    const markers = [];
    for (const left of [80, 590]) {
      for (let index = 0; index < 5; index += 1) {
        markers.push({
          left,
          top: 150 + index * 45,
          width: 22,
          height: 22,
          label: "ABCDE"[index],
        });
      }
    }

    const reconstructed = reconstructTesseractTextWithCircledMarkers(
      rows.join("\n"),
      markers,
    );

    assert.equal(reconstructed.recognizedMarkerCount, 10);
    assert.equal(reconstructed.layoutSplit, true);
    assert.equal(reconstructed.markerColumnBoundary, 566);
    assert.equal(reconstructed.layoutBoundary, 566);
    assert.equal(reconstructed.discardedMarkerOverlapWords, 11);
    assert.equal(reconstructed.discardedMultiMarkerArtifacts, 2);
    assert.equal(reconstructed.discardedBoundaryRuleGlyphs, 2);
    assert.doesNotMatch(reconstructed.text, /90008|VOO/u);
    assert.doesNotMatch(reconstructed.text, /(^|\n)1(?=\n|$)/u);
    assert.ok(
      reconstructed.text.indexOf("QUESTAO 11") <
        reconstructed.text.indexOf("QUESTAO 22"),
      "the left column must remain before the right column",
    );

    const questions = parseExamPages(
      [{ page: 6, text: reconstructed.text }],
      documentHash,
      { questionFormat: "multiple_choice" },
    );
    assert.deepEqual(
      questions.map((question) => question.source_question_number),
      [11, 22],
    );
    for (const question of questions) {
      assert.deepEqual(
        question.options.map((option) => option.id),
        ["a", "b", "c", "d", "e"],
      );
    }
  },
);
