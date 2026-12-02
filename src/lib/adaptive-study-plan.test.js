import {describe,it,expect} from "vitest";
import {buildAdaptiveStudySessions,buildDailyAdaptiveGoals} from "./adaptive-study-plan.js";
const questions=[{id:"q1",discipline:"Português"},{id:"q2",discipline:"Direito"}];
describe("plano adaptativo",()=>{
 it("redistribui minutos para matéria com desempenho fraco e preserva carga",()=>{
  const result=buildAdaptiveStudySessions({subjects:["Português","Direito"],questions,hours:5,days:["Seg","Ter"],attempts:[{questionId:"q1",correct:false,at:"2026-11-26"},{questionId:"q2",correct:true,at:"2026-11-26"}]});
  const sumFor=subject=>result.filter(row=>row.subject===subject).reduce((sum,row)=>sum+row.minutes,0);
  expect(result.reduce((sum,row)=>sum+row.minutes,0)).toBe(300);
  expect(sumFor("Português")).toBeGreaterThan(sumFor("Direito"));
 });
 it("matches discipline names even when accents differ",()=>{
  const result=buildAdaptiveStudySessions({subjects:["Portugues","Direito"],questions,attempts:[{questionId:"q1",correct:false,at:"2026-11-26"},{questionId:"q2",correct:true,at:"2026-11-26"}],hours:2,days:["Seg"]});
  const sumFor=subject=>result.filter(row=>row.subject===subject).reduce((sum,row)=>sum+row.minutes,0);
  expect(sumFor("Portugues")).toBeGreaterThan(sumFor("Direito"));
 });
 it("prioriza a disciplina com maior prioridade Radar AI mesmo quando o histórico isolado é neutro",()=>{
  const profile={recommendations:[{subject:"Direito",priority:2},{subject:"Português",priority:0.1}]};
  const result=buildAdaptiveStudySessions({subjects:["Português","Direito"],questions,hours:4,days:["Seg"],learningProfile:profile});
  const sumFor=subject=>result.filter(row=>row.subject===subject).reduce((sum,row)=>sum+row.minutes,0);
  expect(sumFor("Direito")).toBeGreaterThan(sumFor("Português"));
  expect(result.reduce((sum,row)=>sum+row.minutes,0)).toBe(240);
 });
 it("uses attempts when the question bank is supplied",()=>{
  const result=buildAdaptiveStudySessions({subjects:["Português","Direito"],questions,attempts:[{questionId:"q1",correct:false,at:"2026-11-26"},{questionId:"q2",correct:true,at:"2026-11-26"}],hours:4,days:["Seg"]});
  const sumFor=subject=>result.filter(row=>row.subject===subject).reduce((sum,row)=>sum+row.minutes,0);
  expect(sumFor("Português")).toBeGreaterThan(sumFor("Direito"));
 });
 it("uses canonical recent-window accuracy and priority instead of conflicting raw attempts",()=>{
  const learningProfile={
   topics:[
    {topicKey:"Português::Crase",subject:"Português",totalAttempts:100,recentAttempts:20,weightedAccuracy:0.9},
    {topicKey:"Português::Concordância",subject:"Português",totalAttempts:2,recentAttempts:2,weightedAccuracy:0},
    {topicKey:"Direito::Legalidade",subject:"Direito",totalAttempts:10,recentAttempts:10,weightedAccuracy:0.1},
   ],
   recommendations:[
    {topicKey:"Português::Crase",subject:"Português",priority:0.2},
    {topicKey:"Direito::Legalidade",subject:"Direito",priority:1.8},
   ],
  };
  const result=buildAdaptiveStudySessions({
   subjects:["Português","Direito"],questions,hours:4,days:["Seg"],
   attempts:[{questionId:"q1",correct:false,at:"2026-11-26"},{questionId:"q2",correct:true,at:"2026-11-26"}],
   learningProfile,
  });
  const bySubject=Object.fromEntries(result.map(row=>[row.subject,row]));
  expect(bySubject.Português.accuracy).toBe(82);
  expect(bySubject.Português.attempts).toBe(102);
  expect(bySubject.Direito.accuracy).toBe(10);
  expect(bySubject.Direito.minutes).toBeGreaterThan(bySubject.Português.minutes);
  expect(result.reduce((sum,row)=>sum+row.minutes,0)).toBe(240);
 });
 it("does not fall back to raw attempts when a canonical profile is present but has no valid topic metrics",()=>{
  const result=buildAdaptiveStudySessions({
   subjects:["Português","Direito"],questions,hours:2,days:["Seg"],
   attempts:[{questionId:"q1",correct:false,at:"2026-11-26"},{questionId:"q2",correct:true,at:"2026-11-26"}],
   learningProfile:{topics:[{subject:"Português",totalAttempts:40,recentAttempts:20,weightedAccuracy:null}],recommendations:[]},
  });
  const bySubject=Object.fromEntries(result.map(row=>[row.subject,row]));
  expect(bySubject.Português).toMatchObject({accuracy:50,attempts:0});
  expect(bySubject.Direito).toMatchObject({accuracy:50,attempts:0});
  expect(result.reduce((sum,row)=>sum+row.minutes,0)).toBe(120);
 });
 it("does not blend overlapping discipline names",()=>{
  const result=buildAdaptiveStudySessions({subjects:["Direito","Direito Administrativo"],questions:[{id:"q",discipline:"Direito Administrativo"}],attempts:[{questionId:"q",correct:false,at:"2026-11-26"}],hours:4,days:["Seg"]});
  const admin=result.filter(row=>row.subject==="Direito Administrativo").reduce((sum,row)=>sum+row.minutes,0);
  const general=result.filter(row=>row.subject==="Direito").reduce((sum,row)=>sum+row.minutes,0);
  expect(admin).toBeGreaterThan(general);
 });
 it("creates unique session ids when a subject is split across the same day",()=>{
  const result=buildAdaptiveStudySessions({subjects:["Português","Direito","Matemática"],hours:20,days:["Seg"]});
  expect(new Set(result.map(row=>row.id)).size).toBe(result.length);
 });
 it("calculates daily goals from the redistributed sessions",()=>{
  const sessions=[{day:"Seg",minutes:60,subject:"A"},{day:"Seg",minutes:30,subject:"B"},{day:"Ter",minutes:45,subject:"A"}];
  expect(buildDailyAdaptiveGoals({sessions,days:["Seg","Ter"]})).toEqual([{day:"Seg",minutes:90,subjects:["A","B"],sessions:2},{day:"Ter",minutes:45,subjects:["A"],sessions:1}]);
 });
});
