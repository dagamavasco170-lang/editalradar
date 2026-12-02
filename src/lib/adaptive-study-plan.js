const normalize=value=>String(value||"").normalize("NFD").replace(/[\\u0300-\\u036f]/g,"").toLowerCase().trim();
const matchKey=(target,candidates)=>{
 const key=normalize(target);if(!key)return null;
 return candidates.includes(key)?key:null;
};
function buildCanonicalSubjectStats(topics=[]){
 const stats=new Map();
 for(const topic of topics){
  const subject=normalize(topic?.subject);
  const attempts=Number(topic?.totalAttempts);
  const accuracy=Number(topic?.weightedAccuracy);
  if(!subject||!Number.isFinite(attempts)||attempts<=0||!Number.isFinite(accuracy))continue;
  const row=stats.get(subject)||{attempts:0,correct:0,wrong:0};
  row.attempts+=attempts;
  row.correct+=attempts*Math.max(0,Math.min(1,accuracy));
  row.wrong+=attempts*(1-Math.max(0,Math.min(1,accuracy)));
  stats.set(subject,row);
 }
 return stats;
}
export function buildAdaptiveStudySessions({subjects=[],questions=[],attempts=[],mastery=[],hours=10,days=[],learningProfile={}}={}){
 const chosen=days.filter(day=>["Seg","Ter","Qua","Qui","Sex","Sáb","Dom"].includes(day));
 if(!chosen.length||!subjects.length)return [];
 const hasCanonicalProfile=Array.isArray(learningProfile?.topics);
 const stats=hasCanonicalProfile?buildCanonicalSubjectStats(learningProfile.topics):new Map();
 if(!hasCanonicalProfile){
  const questionMap=new Map(questions.map(q=>[String(q.id),q]));
  const latest=new Map();
  for(const attempt of attempts){if(!attempt?.questionId)continue;const key=String(attempt.questionId),previous=latest.get(key);const at=Date.parse(attempt.at||attempt.timestamp||""),old=Date.parse(previous?.at||previous?.timestamp||"");if(!previous||(!Number.isNaN(at)&&(Number.isNaN(old)||at>=old)))latest.set(key,attempt);}
  for(const attempt of latest.values()){
   const question=questionMap.get(String(attempt.questionId));const subject=question?.discipline||question?.subject||attempt.discipline||attempt.subject;if(!subject)continue;
   const key=normalize(subject),row=stats.get(key)||{attempts:0,correct:0,wrong:0};row.attempts++;if(attempt.correct===true)row.correct++;else row.wrong++;stats.set(key,row);
  }
 }
 const radarPriorityBySubject=new Map();
 for(const recommendation of learningProfile?.recommendations||[]){const key=normalize(recommendation.subject);if(!key)continue;const value=Math.max(0,Math.min(2,Number(recommendation.priority)||0));radarPriorityBySubject.set(key,Math.max(radarPriorityBySubject.get(key)||0,value));}
 const statKeys=[...stats.keys()],radarKeys=[...radarPriorityBySubject.keys()];
 const weighted=subjects.map(subject=>{
  const key=normalize(subject),statKey=matchKey(key,statKeys),stat=statKey?stats.get(statKey):null;
  const accuracy=stat?.attempts?stat.correct/stat.attempts:0.5;
  const attemptsCount=stat?.attempts||0;
  const dueCount=mastery.filter(item=>matchKey(key,[normalize(item.discipline)])===key&&item.due).length;
  const gap=stat?stat.wrong/Math.max(stat.attempts,1):0.5;
  const radarKey=matchKey(key,radarKeys),radarPriority=radarKey?radarPriorityBySubject.get(radarKey)||0:0;
  const weight=1+(1-accuracy)*1.7+Math.min(dueCount,5)*0.3+(attemptsCount<3?0.5:0)+radarPriority*0.7;
  return {subject,weight,accuracy,attempts:attemptsCount,due:dueCount,wrong:stat?.wrong||0,knowledgeGap:gap};
 });
 const total=Math.max(0,Number(hours)||0)*60,weightTotal=weighted.reduce((sum,x)=>sum+x.weight,0);
 const allocations=weighted.map(item=>({...item,minutes:Math.floor(total*item.weight/weightTotal)}));
 let remainder=total-allocations.reduce((sum,x)=>sum+x.minutes,0);for(let i=0;remainder>0;i=(i+1)%allocations.length){allocations[i].minutes++;remainder--;}
 const sessions=[],sessionCounters=new Map();let dayIndex=0;
 for(const item of [...allocations].sort((a,b)=>b.minutes-a.minutes)){
  let remaining=item.minutes;while(remaining>0){const day=chosen[dayIndex%chosen.length],minutes=Math.min(remaining,Math.ceil(item.minutes/chosen.length)),slug=normalize(item.subject).replace(/[^a-z0-9]+/g,"-"),counterKey=day+"-"+slug,ordinal=(sessionCounters.get(counterKey)||0)+1;sessionCounters.set(counterKey,ordinal);sessions.push({id:counterKey+"-"+ordinal,day,subject:item.subject,minutes,accuracy:Math.round(item.accuracy*100),attempts:item.attempts,dueReviews:item.due,knowledgeGap:Math.round(item.knowledgeGap*100)});remaining-=minutes;dayIndex++;}
 }
 return sessions.sort((a,b)=>chosen.indexOf(a.day)-chosen.indexOf(b.day));
}
export function buildDailyAdaptiveGoals({sessions=[],days=[]}={}){
 return days.map(day=>{const items=sessions.filter(s=>s.day===day);return {day,minutes:items.reduce((sum,s)=>sum+s.minutes,0),subjects:items.map(s=>s.subject),sessions:items.length};});
}
