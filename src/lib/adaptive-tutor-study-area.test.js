import {describe,it,expect} from "vitest";
import {normalizeStudyAreaQuestions,buildStudyAreaAdaptiveState,chooseStudyAreaAdaptiveQuestion} from "./adaptive-tutor-study-area.js";
const bank=[{id:"a",discipline:"Português",topic:"Crase",options:[["À","a"],["A","b"]],answer:"a",explanation:"Explica crase."},{id:"b",discipline:"Português",topic:"Crase",options:[["Certo","certo"],["Errado","errado"]],answer:"certo",explanation:"Crase com preposição e artigo."},{id:"c",discipline:"Direito",topic:"Legalidade",options:[["Verdadeiro","v"],["Falso","f"]],answer:"v",explanation:"Legalidade administrativa."}];
describe("Study area adaptive tutor bridge",()=>{
 it("normalizes local option keys into answer indexes",()=>{const n=normalizeStudyAreaQuestions(bank);expect(n.map(q=>q.answerIndex)).toEqual([0,0,0]);});
 it("uses learner performance and filtered question list to select a next question",()=>{const state=buildStudyAreaAdaptiveState({questions:bank,attempts:[{questionId:"a",answer:"b",correct:false,at:"2026-11-28T00:00:00Z"}]});const id=chooseStudyAreaAdaptiveQuestion({state,filteredQuestions:bank,currentQuestionId:"a",answeredQuestionIds:[]});expect(["b","c"]).toContain(id);});
 it("never returns questions outside current UI filters",()=>{const state=buildStudyAreaAdaptiveState({questions:bank});const id=chooseStudyAreaAdaptiveQuestion({state,filteredQuestions:[bank[2]],currentQuestionId:null});expect(id).toBe("c");});
});
