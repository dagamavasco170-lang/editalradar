import {describe,it,expect} from "vitest";
import {buildTutorSignals,buildAdaptiveQuestionPlan,buildAdaptiveTutorFeedback,buildConfusionPatterns,buildPersonalizedRecoveryAdvice,buildMisconceptionDiagnosis,matchesTopicScope} from "./tutor-intelligence.js";
describe("inteligência do tutor adaptativo",()=>{
 it("identifica temas frágeis e sugere dificuldade inicial",()=>{
  const result=buildTutorSignals({topics:[
   {topic:"Crase",discipline:"Português",attempts:2,accuracy:50,unanswered:3,questionCount:8,due:true},
   {topic:"Concordância",discipline:"Português",attempts:6,accuracy:90,unanswered:0,questionCount:8,due:false}
  ]});
  expect(result.topics[0]).toMatchObject({topic:"Crase",suggestedDifficulty:"Fácil",status:"Atenção"});
  expect(result.topics[1].suggestedDifficulty).toBe("Difícil");
 });
 it("calcula indicador de prontidão com métricas de cobertura e consistência",()=>{
  const result=buildTutorSignals({topics:[{topic:"A",attempts:5,accuracy:80,questionCount:10,unanswered:5,due:false}],weeklyProgress:[{attempts:1},{attempts:0}]});
  expect(result).toMatchObject({overallAccuracy:80,coverage:50,consistency:50,readiness:62});
 });
});

 it("monta plano de recuperação por assunto, revisão vencida e nível recomendado",()=>{
  const questions=[{id:"wrong",discipline:"Português",topic:"Crase",difficulty:"Médio"},{id:"new",discipline:"Português",topic:"Crase",difficulty:"Fácil"},{id:"strong",discipline:"Direito",topic:"Princípios",difficulty:"Difícil"}];
  const plan=buildAdaptiveQuestionPlan({questions,latestAttempts:{wrong:{correct:false,at:"2026-11-24T12:00:00Z"},strong:{correct:true,at:"2026-11-25T12:00:00Z"}},now:Date.parse("2026-11-26T12:00:00Z")});
  expect(plan[0]).toMatchObject({id:"wrong",due:true,level:"Fácil"});
  expect(plan.find(row=>row.id==="new")).toMatchObject({level:"Fácil",due:true});
 });

it("feedback reduz nível após erro e sobe após sequência de três acertos",()=>{
 const error=buildAdaptiveTutorFeedback({correct:false,currentLevel:"Médio"});
 expect(error).toMatchObject({progression:"recover",nextLevel:"Fácil"});
 const success=buildAdaptiveTutorFeedback({correct:true,recentTopicAttempts:[{correct:true},{correct:true}],currentLevel:"Médio"});
 expect(success).toMatchObject({progression:"progress",streak:3,nextLevel:"Difícil"});
});

it("detecta padrões de erro repetido e recomenda recuperação baseada no histórico",()=>{
 const questions=[{id:"a",topic:"Crase",discipline:"Português"},{id:"b",topic:"Crase",discipline:"Português"},{id:"c",topic:"Crase",discipline:"Português"}];
 const attempts=[{questionId:"a",correct:false},{questionId:"b",correct:false},{questionId:"c",correct:false}];
 const pattern=buildConfusionPatterns({questions,attempts,topic:"Crase",discipline:"Português"});
 expect(pattern).toMatchObject({attempts:3,wrong:3,accuracy:0,recentWrong:3});
 expect(pattern.patterns.map(item=>item.id)).toContain("error-streak");
 expect(buildPersonalizedRecoveryAdvice({pattern}).join(" ")).toContain("questão Fácil");
});


it("identifica pistas reais do comando, preservando letras acentuadas",()=>{
 const question={topic:"Crase",discipline:"Português",prompt:"Assinale a alternativa incorreta sobre a aplicação da crase.",options:[["A) à","a"],["B) a","b"]]};
 const result=buildMisconceptionDiagnosis({question,selectedAnswer:"b"});
 expect(result.clue).toContain("incorreta");
 expect(result.clue).toContain("crase");
 expect(result.clue).not.toContain("aplicação");
 expect(result.clue).not.toMatch(/[{}\\]/);
});

it("não transforma substantivos aleatórios do enunciado em pistas conceituais",()=>{
 const question={topic:"Provas anteriores",discipline:"Direito",prompt:"Assinale a alternativa correta sobre cubo, democracia e o que a norma propõe.",options:[["A) transparência","a"],["B) acessibilidade","b"]]};
 const result=buildMisconceptionDiagnosis({question,selectedAnswer:"b"});
 expect(result.clue).toBe("correta, provas anteriores");
 expect(result.clue).not.toContain("cubo");
 expect(result.clue).not.toContain("democracia");
 expect(result.clue).not.toContain("propõe");
});

it("separa assuntos homônimos de disciplinas diferentes",()=>{
 const portuguese={topic:"Interpretação de texto",discipline:"Português"};
 const law={topic:"Interpretação de texto",discipline:"Direito"};
 expect(matchesTopicScope(portuguese,{topic:"Interpretação de texto",discipline:"Portugues"})).toBe(true);
 expect(matchesTopicScope(law,{topic:"Interpretação de texto",discipline:"Português"})).toBe(false);
 expect(matchesTopicScope(portuguese,{topic:"Crase",discipline:"Português"})).toBe(false);
});
it("diagnostica a alternativa marcada e prepara revisão reflexiva baseada na questão",()=>{
 const question={topic:"Crase",discipline:"Português",prompt:"Assinale o emprego correto da crase.",options:[["A) à", "a"],["B) a","b"]],explanation:"A crase ocorre na fusão da preposição com o artigo."};
 const result=buildMisconceptionDiagnosis({question,selectedAnswer:"b"});
 expect(result).toMatchObject({selectedLabel:"B) a",topic:"Crase"});
 expect(result.lesson).toContain("fusão");
 expect(result.reflection).toContain("alternativa escolhida");
 expect(result.verification).toContain("nova questão");
});

import {buildGeneratedPractice,evaluateGeneratedReasoning,evaluateReasoningRubric,updateConceptMastery,loadConceptMastery,saveConceptMastery,mergeConceptMastery} from "./tutor-generated-practice.js";
describe("prática autoral e checagem de raciocínio",()=>{
 it("gera exercício aberto vinculado ao tema e explicação quando disponível",()=>{
  const generated=buildGeneratedPractice({question:{topic:"Crase"},explanation:"Crase ocorre na fusão de preposição e artigo."});
  expect(generated.topic).toBe("Crase");
  expect(generated.prompt).toContain("Crase");
  expect(generated.reference).toContain("fusão");
 });
 it("checa estrutura da explicação sem alegar avaliação semântica",()=>{
  const response="A regra se aplica porque o exemplo mostra o conceito quando o caso ocorre. Portanto, essa relação explica a situação concreta e o resultado, demonstrando como ela orienta a conclusão apresentada no caso concreto.";
  expect(evaluateGeneratedReasoning({text:response}).complete).toBe(true);
  expect(evaluateGeneratedReasoning({text:"Sim, porque."}).complete).toBe(false);
 });
});

describe("tutor: exercício autoral, avaliação orientativa e domínio",()=>{
 it("extrai critérios do texto de referência e gera proposta aberta",()=>{
  const practice=buildGeneratedPractice({question:{topic:"Crase"},explanation:"A crase ocorre na fusão de preposição e artigo feminino."});
  expect(practice.criteria).toContain("crase");
  expect(practice.criteria).toContain("fusao");
  expect(practice.prompt).toContain("Crase");
 });
 it("avalia presença de termos essenciais e estrutura sem afirmar semântica",()=>{
  const reference="A crase ocorre na fusão de preposição e artigo feminino.";
  const result=evaluateGeneratedReasoning({text:"A crase ocorre na fusão de preposição e artigo feminino porque essa regra se aplica neste exemplo. Portanto, a regra explica a situação apresentada e demonstra como o artigo determina a aplicação correta nesse contexto específico.",reference});
  expect(result.coverage).toBeGreaterThan(0);
  expect(result.score).not.toBeNull();
  expect(result.feedback).toContain("checagem lexical");
 });
 it("atualiza domínio estimado com suavização e limites",()=>{
  expect(updateConceptMastery(50,{score:100})).toBe(50);
  expect(updateConceptMastery(95,{score:100})).toBeLessThanOrEqual(100);
  expect(updateConceptMastery(10,{score:0})).toBeGreaterThanOrEqual(0);
 });
});

describe("persistência isolada do domínio por usuário",()=>{
 const createStorage=()=>{const data=new Map();return {getItem:key=>data.has(key)?data.get(key):null,setItem:(key,value)=>data.set(key,value),data};};
 it("mantém progresso separado entre contas e visitante",()=>{
  const storage=createStorage();
  saveConceptMastery("user-a",{Crase:70},storage);
  saveConceptMastery("user-b",{Crase:20},storage);
  saveConceptMastery(null,{Crase:5},storage);
  expect(loadConceptMastery("user-a",storage)).toEqual({Crase:70});
  expect(loadConceptMastery("user-b",storage)).toEqual({Crase:20});
  expect(loadConceptMastery(null,storage)).toEqual({Crase:5});
 });
 it("recupera armazenamento ausente, inválido ou com formato inesperado",()=>{
  const storage=createStorage();
  expect(loadConceptMastery("missing",storage)).toEqual({});
  storage.setItem("er-concept-mastery:broken","{");
  storage.setItem("er-concept-mastery:array","[]");
  expect(loadConceptMastery("broken",storage)).toEqual({});
  expect(loadConceptMastery("array",storage)).toEqual({});
 });
 it("retorna false sem quebrar a tela quando o armazenamento falha",()=>{
  const storage={getItem(){throw Error("blocked");},setItem(){throw Error("blocked");}};
  expect(loadConceptMastery("user",storage)).toEqual({});
  expect(saveConceptMastery("user",{Crase:50},storage)).toBe(false);
 });
});

describe("sincronização do domínio de conceitos",()=>{
 it("combina progresso local e da conta sem perder o maior domínio registrado",()=>{
  expect(mergeConceptMastery({Crase:60,Concordancia:40},{Crase:75,Raciocinio:30})).toEqual({
   Crase:75,Concordancia:40,Raciocinio:30
  });
 });
 it("ignora dados remotos fora do formato de objeto",()=>{
  expect(mergeConceptMastery(["inválido"],{Crase:20})).toEqual({Crase:20});
 });
});


describe("rubrica estrutural para respostas abertas", () => {
 it("avalia conceito, aplicação e justificativa separadamente sem alegar semântica", () => {
  const result = evaluateReasoningRubric({ fields: {
   concept: "A legalidade determina que o agente público atue conforme a autorização prevista no ordenamento jurídico.",
   application: "No exemplo, o servidor só pode praticar o ato quando houver competência e fundamento normativo aplicável.",
   justification: "Isso ocorre porque a atuação administrativa depende de autorização jurídica e deve respeitar os limites definidos pela norma."
  }});
  expect(result).toMatchObject({
   mode: "structural-rubric", complete: true, completionPercent: 100,
   completedCount: 3, totalCriteria: 3, semanticValidated: false, score: null,
  });
 });

 it("indica a dimensão ausente sem comparar palavras-chave da referência", () => {
  const result = evaluateReasoningRubric({ fields: {
   concept: "A regra exige fundamento normativo e limita a atuação de quem exerce função pública.",
   application: "No caso concreto, o agente verifica a competência antes de praticar o ato administrativo.",
   justification: ""
  }});
  expect(result.complete).toBe(false);
  expect(result.completionPercent).toBe(67);
  expect(result.criteria.find(item => item.key === "justification").complete).toBe(false);
  expect(result.feedback).toContain("Justificativa da aplicação");
  expect(result.semanticValidated).toBe(false);
 });

 it("não permite que a conclusão estrutural atualize domínio validado", () => {
  const assessment = evaluateReasoningRubric({ fields: {
   concept: "Uma descrição longa da regra geral aplicável ao assunto.",
   application: "Um exemplo completo em que a regra se aplica ao fato descrito.",
   justification: "Uma justificativa detalhada que conecta a regra ao exemplo criado."
  }});
  expect(updateConceptMastery(42, assessment)).toBe(42);
 });
});
