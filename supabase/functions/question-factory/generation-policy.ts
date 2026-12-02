// General web-source question generation remains disabled until the bank uses only
// faithful transcriptions of official exam PDFs with traceable page/hash evidence.
export const GENERAL_WEB_QUESTION_GENERATION_ENABLED = false;

const GENERATION_MODES = new Set(["scheduled", "generate"]);

export function isQuestionFactoryModeAllowed(mode: string): boolean {
  return !GENERATION_MODES.has(mode) || GENERAL_WEB_QUESTION_GENERATION_ENABLED;
}
