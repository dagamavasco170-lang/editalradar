import test from "node:test";
import assert from "node:assert/strict";
import {
  filterOversizedHeadingLines,
  hasQuestionNumberSequenceGap,
  parseExamPages,
  parseTesseractTsv,
  reconstructTesseractTextWithCircledMarkers,
  selectBestImageOcrPass,
  sha256,
} from "./import-official-exam-pdf.mjs";

const documentHash = sha256("circled-option-marker-regression");

test("prefers reconstructed option markers over stale raw TSV layout", () => {
  const reconstructed = [
    "QUESTÃO 01",
    "Assinale a alternativa correta sobre o procedimento.",
    "[A] Primeira alternativa suficientemente extensa.",
    "[B] Segunda alternativa suficientemente extensa.",
    "[C] Terceira alternativa suficientemente extensa.",
    "[D] Quarta alternativa suficientemente extensa.",
    "[E] Quinta alternativa suficientemente extensa.",
  ].join("\n");
  const staleLayout = [
    "1",
    "Assinale a alternativa correta sobre o procedimento.",
    "Primeira alternativa",
    "Segunda alternativa",
    "Terceira alternativa",
    "Quarta alternativa",
    "Quinta alternativa",
  ].join("\n");

  const selected = selectBestImageOcrPass([
    {
      psm: 6,
      text: staleLayout,
      layoutText: staleLayout,
      meanConfidence: 99,
      words: 80,
    },
    {
      psm: 4,
      text: reconstructed,
      layoutText: staleLayout,
      circledOptionReconstruction: true,
      meanConfidence: 84,
      words: 80,
    },
  ]);

  assert.equal(selected.psm, 4);
  assert.equal(selected.text, reconstructed);
  assert.equal(selected.structuralQuestionCount, 1);
  assert.equal(selected.structuralOptionCount, 5);
});
const tsvHeader = [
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

const createTsvFixture = () => {
  const rows = [tsvHeader];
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
  const addQuestion = (
    left,
    number,
    title,
    firstOptionTop,
    optionGap,
    header = "QUESTÃO",
  ) => {
    addWords(left, 100, [header, String(number), ...title.split(" ")]);
    const options = [
      "Primeira alternativa com conteúdo textual suficiente.",
      "Segunda alternativa com conteúdo textual suficiente.",
      "Terceira alternativa com conteúdo textual suficiente.",
      "Quarta alternativa com conteúdo textual suficiente.",
      "Quinta alternativa com conteúdo textual suficiente.",
    ];
    for (let index = 0; index < options.length; index += 1) {
      const top = firstOptionTop + index * optionGap;
      addWord(left, top, 22, 22, "©");
      addWords(left + 30, top, options[index].split(" "));
    }
  };
  return { rows, addWord, addQuestion };
};

const createMarkers = (lefts, firstTop, gap) => {
  const markers = [];
  for (const left of lefts) {
    for (let index = 0; index < 5; index += 1) {
      markers.push({
        left,
        top: firstTop + index * gap,
        width: 22,
        height: 22,
        label: "ABCDE"[index],
      });
    }
  }
  return markers;
};

test("parses bracketed OCR labels from normalized option markers", () => {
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

test("rebuilds two-column order using verified marker glyphs", () => {
  const fixture = createTsvFixture();
  fixture.addQuestion(
    80,
    1,
    "Assinale a opção correta no caso concreto.",
    140,
    30,
  );
  fixture.addQuestion(
    590,
    2,
    "Assinale a alternativa correta sobre o tema.",
    140,
    30,
  );
  const reconstructed = reconstructTesseractTextWithCircledMarkers(
    fixture.rows.join("\n"),
    createMarkers([80, 590], 140, 30),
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
  for (const question of questions) {
    assert.deepEqual(
      question.options.map((option) => option.id),
      ["a", "b", "c", "d", "e"],
    );
  }
});

test("filters marker lanes and removes ruling-line OCR artifacts", () => {
  const fixture = createTsvFixture();
  fixture.addQuestion(
    80,
    11,
    "Assinale a opção correta no caso concreto.",
    150,
    45,
    "QUESTAO",
  );
  fixture.addQuestion(
    590,
    22,
    "Assinale a alternativa correta sobre o tema.",
    150,
    45,
    "QUESTAO",
  );
  fixture.addWord(80, 145, 20, 205, "90008");
  fixture.addWord(590, 145, 20, 205, "VOO");
  fixture.addWord(75, 148, 43, 40, "O");
  fixture.addWord(560, 390, 4, 15, "1");
  fixture.addWord(1080, 390, 4, 15, "1");

  const reconstructed = reconstructTesseractTextWithCircledMarkers(
    fixture.rows.join("\n"),
    createMarkers([80, 590], 150, 45),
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
});

test(
  "preserves oversized question-number headings during column recovery",
  () => {
    const rows = [tsvHeader];
    let wordNumber = 1;

    const addLine = (lineNumber, top, height, words) => {
      let left = 40;
      for (const word of words) {
        const width = Math.max(12, word.length * 8);
        rows.push(
          [
            "5",
            "1",
            "1",
            "1",
            String(lineNumber),
            String(wordNumber++),
            String(left),
            String(top),
            String(width),
            String(height),
            "92",
            word,
          ].join("\t"),
        );
        left += width + 5;
      }
    };

    addLine(1, 100, 42, ["QUESTÃO", "25"]);
    addLine(2, 160, 48, ["DIREITO", "ADMINISTRATIVO"]);
    for (let index = 0; index < 8; index += 1) {
      addLine(3 + index, 220 + index * 24, 22, [
        "Texto",
        "de",
        "apoio" + index,
      ]);
    }

    const filtered = filterOversizedHeadingLines(rows.join("\n"));
    const parsed = parseTesseractTsv(filtered.tsv);

    assert.match(filtered.tsv, /QUESTÃO/);
    assert.match(filtered.tsv, /25/);
    assert.doesNotMatch(filtered.tsv, /DIREITO|ADMINISTRATIVO/u);
    assert.deepEqual(filtered.removedLines, ["DIREITO ADMINISTRATIVO"]);
    assert.match(parsed.text, /QUESTÃO 25/u);
  },
);

test(
  "separates consecutive column questions when each question heading is retained",
  () => {
    const pages = [
      {
        page: 8,
        text: [
          "QUESTÃO 24",
          "Acerca do poder de polícia, assinale a opção correta.",
          "[A] Primeira alternativa da questão vinte e quatro.",
          "[B] Segunda alternativa da questão vinte e quatro.",
          "[C] Terceira alternativa da questão vinte e quatro.",
          "[D] Quarta alternativa da questão vinte e quatro.",
          "[E] Quinta alternativa da questão vinte e quatro.",
          "QUESTÃO 25",
          "Acerca da responsabilidade civil do Estado, assinale a opção correta.",
          "[A] Primeira alternativa da questão vinte e cinco.",
          "[B] Segunda alternativa da questão vinte e cinco.",
          "[C] Terceira alternativa da questão vinte e cinco.",
          "[D] Quarta alternativa da questão vinte e cinco.",
          "[E] Quinta alternativa da questão vinte e cinco.",
        ].join("\n"),
      },
    ];
    const diagnostics = [];
    const questions = parseExamPages(pages, documentHash, {
      diagnostics,
      questionFormat: "multiple_choice",
    });

    assert.deepEqual(
      questions.map((question) => question.source_question_number),
      [24, 25],
    );
    for (const question of questions) {
      assert.deepEqual(
        question.options.map((option) => option.id),
        ["a", "b", "c", "d", "e"],
      );
    }
    assert.equal(
      diagnostics.filter((entry) => entry.accepted === false).length,
      0,
    );
  },
);

test("fails closed when a second A–E block has no OCR question heading", () => {
  const pages = [
    {
      page: 8,
      text: [
        "QUESTÃO 24",
        "Acerca do poder de polícia, assinale a opção correta.",
        "[A] Primeira alternativa da questão vinte e quatro.",
        "[B] Segunda alternativa da questão vinte e quatro.",
        "[C] Terceira alternativa da questão vinte e quatro.",
        "[D] Quarta alternativa da questão vinte e quatro.",
        "[E] Quinta alternativa da questão vinte e quatro.",
        "Acerca da responsabilidade civil do Estado, assinale a opção correta.",
        "[A] Primeira alternativa da questão vinte e cinco.",
        "[B] Segunda alternativa da questão vinte e cinco.",
        "[C] Terceira alternativa da questão vinte e cinco.",
        "[D] Quarta alternativa da questão vinte e cinco.",
        "[E] Quinta alternativa da questão vinte e cinco.",
      ].join("\n"),
    },
  ];
  const diagnostics = [];
  const candidates = parseExamPages(pages, documentHash, {
    diagnostics,
    preserveRejectedCandidates: true,
    questionFormat: "multiple_choice",
  });

  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].extraction_status, "needs_review");
  assert.ok(
    candidates[0].extraction_flags.includes("option_count_out_of_range"),
  );
  assert.ok(candidates[0].extraction_flags.includes("duplicate_option_ids"));
  assert.equal(diagnostics[0].accepted, false);
});

test("detects question-number gaps within and across OCR pages", () => {
  assert.equal(hasQuestionNumberSequenceGap([24, 26], 23), true);
  assert.equal(hasQuestionNumberSequenceGap([79, 80, 81], 77), true);
  assert.equal(hasQuestionNumberSequenceGap([24, 25, 26], 23), false);
  assert.equal(hasQuestionNumberSequenceGap([79, 80], null), false);
  assert.equal(hasQuestionNumberSequenceGap([24, 23, 25], 23), false);
});
