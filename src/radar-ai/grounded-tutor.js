import { buildTutorContext } from "./context-builder.js";
import { evaluateTutorAnswer } from "./evaluation.js";
import { RADAR_AI_GUIDELINES } from "./system-guidelines.js";

const OUTPUT_CONTRACT = Object.freeze({
  text: "string",
  claims: "array of { text, evidence: [{ sourceId, quote }] }",
  references: "array of { sourceId, title, url }",
  pedagogy: {
    steps: "at least two explanatory steps",
    alternatives: "at least two alternative analyses",
    takeaway: "didactic summary",
    nextStep: "recommended study action",
  },
});

/**
 * Provider-neutral orchestration for an auditable tutor response.
 * The caller supplies a model adapter; this module never selects or calls a provider itself.
 * Lexical retrieval is a deterministic baseline, not semantic search.
 */
export async function runGroundedTutor({ chunks = [], question = "", generate, filters = {} } = {}) {
  if (typeof generate !== "function") {
    throw new TypeError("A model adapter function must be provided explicitly.");
  }

  const context = buildTutorContext(chunks, question, filters);
  if (!context.grounded) {
    return {
      status: "insufficient-evidence",
      answer: null,
      sources: [],
      evaluation: null,
      limitations: context.limitations,
    };
  }

  const candidate = await generate({
    task: "tutor",
    question: context.question,
    contextText: context.contextText,
    sources: context.sources,
    outputContract: OUTPUT_CONTRACT,
    systemGuidelines: RADAR_AI_GUIDELINES,
  });

  const evaluation = evaluateTutorAnswer(candidate, context.sources);
  if (!evaluation.passed) {
    return {
      status: "blocked",
      answer: null,
      sources: context.sources,
      evaluation,
      limitations: [
        ...evaluation.limitations,
        "A resposta gerada foi bloqueada porque não cumpriu os requisitos de evidência e completude pedagógica.",
      ],
    };
  }

  return {
    status: "ready-for-review",
    answer: candidate,
    sources: context.sources,
    evaluation,
    limitations: [
      "A recuperação usa correspondência lexical; não é busca semântica.",
      "A validação confirma rastreabilidade literal e estrutura, não entailment, correção factual ou eficácia pedagógica.",
      "A resposta exige revisão apropriada antes de publicação ou uso como gabarito oficial.",
    ],
  };
}
