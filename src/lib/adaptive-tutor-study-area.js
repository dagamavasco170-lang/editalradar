import { buildAdaptiveTutorState, selectAdaptiveQuestion } from "../radar-ai/adaptive-tutor.js";
const normalizeKey=(value)=>String(value??"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLocaleLowerCase("pt-BR").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
export function normalizeStudyAreaQuestions(questions=[]) {
 return questions.map(q=>{
  const options=(Array.isArray(q.options)?q.options:[]).map(o=>Array.isArray(o)?String(o[0]??""):String(o?.text??o?.label??o??"")).filter(Boolean);
  const answer=String(q.answer??"").trim().toLowerCase();
  const originalOptions=Array.isArray(q.options)?q.options:[];
  const answerIndex=originalOptions.findIndex(o=>Array.isArray(o)?String(o[1]??"").toLowerCase()===answer||String(o[0]??"").toLowerCase()===answer:String(o?.id??o?.key??o).toLowerCase()===answer);
  return {...q,id:String(q.id),subject:q.discipline??q.subject??"",topicKey:normalizeKey(q.topic),options,answerIndex,explanation:q.explanation??"",sourceUrl:q.sourceUrl??null};
 }).filter(q=>q.topicKey&&q.options.length>=2&&Number.isInteger(q.answerIndex)&&q.answerIndex>=0&&q.answerIndex<q.options.length);
}
export function buildStudyAreaAdaptiveState({questions=[],attempts=[],now=new Date(),topicWeights={}}={}) {
 const normalized=normalizeStudyAreaQuestions(questions);
 const byId=new Map(normalized.map(q=>[q.id,q]));
 const mappedAttempts=attempts.map(a=>{
  const q=byId.get(String(a.questionId));
  if(!q)return null;
  const answer=String(a.answer??"").toLowerCase();
  const answerIndex=(Array.isArray(a.answer)?a.answer: q.options).findIndex?.(x=>String(x).toLowerCase()===answer);
  return {questionId:String(a.questionId),topicKey:q.topicKey,subject:q.subject,correct:Boolean(a.correct),timestamp:a.at??a.timestamp,responseTimeMs:a.responseTimeMs};
 }).filter(Boolean);
 return buildAdaptiveTutorState({questions:normalized,attempts:mappedAttempts,now,topicWeights});
}
export function chooseStudyAreaAdaptiveQuestion({state,filteredQuestions=[],currentQuestionId=null,answeredQuestionIds=[]}={}) {
 const visibleIds=new Set(filteredQuestions.map(q=>String(q.id)));
 const excluded=[...answeredQuestionIds.map(String),...state.questions.filter(q=>!visibleIds.has(String(q.id))).map(q=>q.id),...(currentQuestionId?[String(currentQuestionId)]:[])];
 const selected=selectAdaptiveQuestion(state,{excludedQuestionIds:excluded});
 return selected?String(selected.id):null;
}
