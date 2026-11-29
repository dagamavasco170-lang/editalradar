import { describe, expect, it } from "vitest";
import { analyzeExamBoardStyle } from "./exam-board-style-fingerprint.js";

const q = (id, board, statement, options=["A alternativa correta","Outra alternativa incorreta"]) => ({
 id, subject:"Direito Administrativo", topic:"Atos", statement, options, answerIndex:0, board, sourceUrl:"https://example.org/prova"
});

describe("exam board style fingerprint", () => {
 it("describes text signals per board with explicit denominators", () => {
  const result = analyzeExamBoardStyle([
   q("1","Banca X","Assinale a alternativa incorreta conforme o art. 5º da lei."),
   q("2","Banca X","Considere a situação hipotética de um servidor e assinale a correta."),
   q("3","Banca Y","O conceito de legalidade significa o quê?")
  ]);
  expect(result.totalValid).toBe(3);
  const x=result.boards.find(b=>b.board==="banca-x");
  expect(x.sampleSize).toBe(2);
  expect(x.sampleBand).toBe("small");
  expect(x.signals.find(s=>s.key==="negative-command").count).toBe(1);
  expect(x.signals.find(s=>s.key==="legal-citation").count).toBe(1);
  expect(x.signals.find(s=>s.key==="scenario").count).toBe(1);
  expect(result.boards.find(b=>b.board==="banca-y").signals.find(s=>s.key==="direct-concept").count).toBe(1);
 });
 it("reports invalid records instead of silently including them", () => {
  const result=analyzeExamBoardStyle([q("ok","Banca","Texto válido suficientemente longo para ser analisado."),{id:"bad"}]);
  expect(result.totalValid).toBe(1);
  expect(result.rejectedCount).toBe(1);
  expect(result.rejected[0].errors).toContain("missing-subject");
 });
 it("rejects duplicate question IDs and avoids generic scenario false positives", () => {
  const result = analyzeExamBoardStyle([
   q("same","Banca","Servidor João trabalha em determinado órgão e aplica o conceito de legalidade."),
   q("same","Banca","Caso concreto exige análise contextual."),
   q("unique","Banca","Caso concreto exige análise contextual e texto com extensão suficiente.")
  ]);
  expect(result.totalValid).toBe(2);
  expect(result.rejected).toContainEqual({ id: "same", errors: ["duplicate-id"] });
  const board = result.boards[0];
  expect(board.sampleBand).toBe("small");
  expect(board.signals.find(s => s.key === "scenario").count).toBe(1);
 });
 it("returns no fabricated trend for an empty sample", () => {
  expect(analyzeExamBoardStyle([])).toEqual({totalValid:0,rejectedCount:0,boards:[],rejected:[]});
 });
});
