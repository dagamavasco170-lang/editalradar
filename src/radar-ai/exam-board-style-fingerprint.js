/** Evidence-based descriptive fingerprint for exam-board question styles. */
import { normalizeQuestionRecord } from "./question-intelligence.js";

const patterns = [
  { key: "negative-command", label: "Comando negativo (incorreta, exceto, não)", regex: /\b(incorreta|incorrecta|exceto|não|nao)\b/i },
  { key: "legal-citation", label: "Referência normativa explícita", regex: /\b(art(?:igo)?\.?\s*\d+|lei\s*(?:n[ºo.]?\s*)?\d|decreto\s*(?:n[ºo.]?\s*)?\d|constitui[cç][aã]o)\b/i },
  { key: "scenario", label: "Enunciado contextualizado/caso", regex: /\b(caso hipotético|situa[cç][aã]o hipot[eé]tica|caso concreto|situa[cç][aã]o apresentada|contexto apresentado|considere o contexto)\b/i },
  { key: "assertions", label: "Itens de afirmação (I, II, III)", regex: /\b(afirma[cç][oõ]es|assertivas|itens?\s+i\s+e\s+ii)\b|\bI\s*[,;.]?\s*II(?:\s*[,;.]?\s*III)?\b/i },
  { key: "direct-concept", label: "Pergunta conceitual direta", regex: /\b(conceito|define|defini[cç][aã]o|caracteriza|significa)\b/i },
];
function sampleBandFor(n) { return n < 10 ? "small" : n < 30 ? "medium" : "large"; }

/**
 * Summarizes observed text patterns by exam board.
 * Results are descriptive only and must not be interpreted as predictive probability.
 */
export function analyzeExamBoardStyle(records = []) {
  const valid = [], rejected = [];
  const ids = new Set();
  for (const record of Array.isArray(records) ? records : []) {
    const result = normalizeQuestionRecord(record);
    if (!result.valid) { rejected.push({ id: record?.id ?? null, errors: result.errors }); continue; }
    if (ids.has(result.question.id)) { rejected.push({ id: result.question.id, errors: ["duplicate-id"] }); continue; }
    ids.add(result.question.id);
    valid.push(result.question);
  }
  const groups = new Map();
  for (const q of valid) {
    const board = q.boardKey || "unspecified";
    if (!groups.has(board)) groups.set(board, { board, questions: [] });
    groups.get(board).questions.push(q);
  }
  const boards = [...groups.values()].map(({ board, questions }) => {
    const n = questions.length;
    const signalCounts = patterns.map(({ key, label, regex }) => {
      const count = questions.filter(q => regex.test(q.statement)).length;
      return { key, label, count, share: n ? Number((count / n).toFixed(4)) : 0 };
    }).sort((a,b) => b.count - a.count || a.key.localeCompare(b.key));
    const optionCounts = questions.map(q => q.options.length);
    const statementLengths = questions.map(q => q.statement.length);
    const average = (xs) => xs.length ? Number((xs.reduce((sum,x)=>sum+x,0)/xs.length).toFixed(1)) : 0;
    return {
      board, sampleSize: n, sampleBand: sampleBandFor(n),
      statementLength: { average: average(statementLengths), min: Math.min(...statementLengths), max: Math.max(...statementLengths) },
      optionsPerQuestion: { average: average(optionCounts), min: Math.min(...optionCounts), max: Math.max(...optionCounts) },
      signals: signalCounts,
      disclaimer: "Descritivo do corpus informado; não representa toda a banca nem prevê prova futura."
    };
  }).sort((a,b) => b.sampleSize - a.sampleSize || a.board.localeCompare(b.board));
  return { totalValid: valid.length, rejectedCount: rejected.length, boards, rejected };
}
