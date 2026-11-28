import {describe,it,expect} from "vitest";
import {evaluateGeneratedReasoning,updateConceptMastery} from "./tutor-generated-practice.js";
describe("avaliação de prática discursiva gerada",()=>{
 it("marca avaliação como lexical e não semântica",()=>{
  const reference="Legalidade administração pública conforme lei princípio administrativo";
  const result=evaluateGeneratedReasoning({text:"A legalidade significa que a administração pública atua conforme a lei. Portanto esse princípio administrativo deve ser seguido em todas as decisões e fundamentar cada ato praticado pelos agentes, garantindo transparência e respeito às regras vigentes.",reference});
  expect(result.semanticValidated).toBe(false);
  expect(result.heuristicScore).toBe(result.score);
  expect(result.feedback).toContain("checagem lexical");
 });
 it("não aumenta domínio com pontuação lexical não validada",()=>{
  expect(updateConceptMastery(40,{score:100,semanticValidated:false})).toBe(40);
  expect(updateConceptMastery(40,{score:100})).toBe(40);
 });
 it("permite atualização somente quando há validação semântica explicitamente marcada",()=>{
  expect(updateConceptMastery(40,{score:100,semanticValidated:true})).toBe(61);
 });
});
