import test from "node:test";
import assert from "node:assert/strict";
import {
  filterOversizedHeadingLines,
  pageNeedsStructuralRecovery,
  parseExamPages,
  reconcileColumnRecovery
} from "./import-official-exam-pdf.mjs";

// FGV-style booklet: bare question numbers, explicit "(A)" labels, no bare options.
const FGV = { questionFormat: "multiple_choice", allowNumberedMultipleChoice: true, allowBareOptions: false };

const Q35 = [
  "35",
  "Sobre metodos de aprendizado, analise as afirmativas a seguir e assinale a opcao correta.",
  "As afirmativas sao, respectivamente,",
  "(A) V - V - F.",
  "(B) F - V - V.",
  "(C) V - F - V.",
  "(D) V - V - V.",
  "(E) F - F - V."
];

// Reading where OCR dropped the (B) and (D) labels of Q36 and left them as stray
// fragments at the end of the page (what PSM 3 produced on the real booklet).
const Q36_LABELS_LOST = [
  "36",
  "Uma universidade federal pretende integrar bases de dados cadastrais e deseja saber como proceder.",
  "(A) Deve formular um pedido via servico de informacoes ao cidadao.",
  "Esta impedida de realizar a integracao automatizada em qualquer hipotese.",
  "(C) Deve solicitar que o ente gestor publique a relacao completa de dados.",
  "Deve utilizar os mecanismos oficiais de interoperabilidade governamental.",
  "(E) Deve ser concedido acesso amplo e irrestrito a todos os servidores.",
  "(B",
  "(D"
];

const Q36_LABELS_OK = [
  "36",
  "Uma universidade federal pretende integrar bases de dados cadastrais e deseja saber como proceder.",
  "(A) Deve formular um pedido via servico de informacoes ao cidadao.",
  "(B) Esta impedida de realizar a integracao automatizada em qualquer hipotese.",
  "(C) Deve solicitar que o ente gestor publique a relacao completa de dados.",
  "(D) Deve utilizar os mecanismos oficiais de interoperabilidade governamental.",
  "(E) Deve ser concedido acesso amplo e irrestrito a todos os servidores."
];

const page = lines => [{ page: 1, text: lines.join("\n") }];

test("lost (B)/(D) labels in Q36 reproduce the real failure: Q36 rejected and Q35 absorbs its lines", () => {
  const diagnostics = [];
  const parsed = parseExamPages(page([...Q35, ...Q36_LABELS_LOST]), "0".repeat(64), { ...FGV, diagnostics });
  assert.equal(parsed.length, 0, "neither question may be silently accepted");
  const reasons = diagnostics.flatMap(entry => entry.rejectionReasons || []);
  assert.ok(reasons.includes("no_following_option_sequence"));
  assert.ok(reasons.includes("duplicate_option_ids"));
  assert.ok(pageNeedsStructuralRecovery(page([...Q35, ...Q36_LABELS_LOST])[0].text, FGV));
});

test("a page that parses cleanly does not trigger column recovery", () => {
  assert.equal(pageNeedsStructuralRecovery([...Q35, ...Q36_LABELS_OK].join("\n"), FGV), false);
});

test("spacing and possible logical-symbol corruption stay quarantined without column recovery", () => {
  // Q28-like: structurally valid, but OCR may have replaced logical glyphs.
  // Re-reading the layout cannot validate those symbols; human visual review remains required.
  const text = [
    "28",
    "Considere as proposicoes a seguir, onde p:osensor A detecta uma anomalia e q:osensor B detecta uma anomalia.",
    "A proposicao que representa o acionamento do alerta e",
    "(A) [(pVq)A-r]v(pAq)",
    "(B) [(pAq)A-r]v(pAq)",
    "(C) [(eVq)Ar]v(pA-q)",
    "(D) [(pvq)v-r]v(pAq)",
    "(E) [(pVq)A=r]A(pvq)"
  ].join("\n");
  const diagnostics = [];
  const parsed = parseExamPages([{ page: 1, text }], "0".repeat(64), { ...FGV, diagnostics });
  assert.equal(parsed.length, 0);
  assert.deepEqual(diagnostics[0].rejectionReasons, [
    "possible_logical_symbol_corruption",
    "suspicious_word_spacing"
  ]);
  assert.equal(diagnostics[0].extraction_status, "needs_review");
  assert.equal(pageNeedsStructuralRecovery(text, FGV), false);
});

test("recovered reading is applied only when it recovers more questions", () => {
  const original = [...Q35, ...Q36_LABELS_LOST].join("\n");
  const recovered = [...Q35, ...Q36_LABELS_OK].join("\n");
  const result = reconcileColumnRecovery(original, recovered, FGV);
  assert.equal(result.applied, true);
  assert.deepEqual(result.newlyRecoveredQuestionNumbers, [35, 36]);
  const same = reconcileColumnRecovery(recovered, recovered, FGV);
  assert.equal(same.applied, false);
  assert.equal(same.reason, "no_additional_questions_recovered");
});

test("recovered Q36 keeps (B) and (D) text on their own alternatives, in order", () => {
  const parsed = parseExamPages(page([...Q35, ...Q36_LABELS_OK]), "0".repeat(64), FGV);
  assert.deepEqual(parsed.map(question => question.source_question_number), [35, 36]);
  const q36 = parsed[1];
  assert.deepEqual(q36.options.map(option => option.id), ["a", "b", "c", "d", "e"]);
  assert.equal(q36.options[1].text, "Esta impedida de realizar a integracao automatizada em qualquer hipotese.");
  assert.equal(q36.options[3].text, "Deve utilizar os mecanismos oficiais de interoperabilidade governamental.");
  assert.equal(parsed[0].options.length, 5);
});

test("recovery is refused when it would change a question the original already accepted", () => {
  // Original reading accepts Q35 and has nothing for Q36.
  const original = Q35.join("\n");
  // Recovered reading recovers Q36 but silently alters Q35's last alternative.
  const alteredQ35 = [...Q35.slice(0, -1), "(E) F - F - F.", ...Q36_LABELS_OK].join("\n");
  const refused = reconcileColumnRecovery(original, alteredQ35, FGV);
  assert.equal(refused.applied, false);
  assert.equal(refused.reason, "recovery_would_change_accepted_question_35");
  // Same recovery with Q35 untouched is accepted and only adds Q36.
  const faithful = reconcileColumnRecovery(original, [...Q35, ...Q36_LABELS_OK].join("\n"), FGV);
  assert.equal(faithful.applied, true);
  assert.deepEqual(faithful.newlyRecoveredQuestionNumbers, [36]);
});

function tsvRow(block, line, word, height, text) {
  return ["5", "1", String(block), "1", String(line), String(word), "10", "10", "50", String(height), "95", text].join("\t");
}

const TSV_HEADER = "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext";

test("oversized section-title lines are removed and reported, body lines are kept", () => {
  const rows = [TSV_HEADER,
    tsvRow(1, 1, 1, 33, "Legislacao"), tsvRow(1, 1, 2, 33, "Acerca"),
    tsvRow(1, 2, 1, 33, "Informacao"), tsvRow(1, 2, 2, 33, "Dados")];
  for (let line = 1; line <= 12; line += 1) rows.push(tsvRow(2, line, 1, 20, "corpo" + line), tsvRow(2, line, 2, 20, "texto"));
  const { tsv, removedLines } = filterOversizedHeadingLines(rows.join("\n"));
  assert.deepEqual(removedLines, ["Legislacao Acerca", "Informacao Dados"]);
  assert.ok(!tsv.includes("Legislacao"));
  assert.ok(tsv.includes("corpo12"));
});

test("heading filter leaves uniform pages and large share of tall lines untouched", () => {
  const uniform = [TSV_HEADER];
  for (let line = 1; line <= 12; line += 1) uniform.push(tsvRow(1, line, 1, 20, "linha" + line));
  assert.deepEqual(filterOversizedHeadingLines(uniform.join("\n")).removedLines, []);
  const manyTall = [TSV_HEADER];
  for (let line = 1; line <= 12; line += 1) manyTall.push(tsvRow(1, line, 1, line <= 6 ? 40 : 20, "linha" + line));
  assert.deepEqual(filterOversizedHeadingLines(manyTall.join("\n")).removedLines, []);
});
