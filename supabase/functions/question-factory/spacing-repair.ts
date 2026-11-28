export const MAX_SPACING_REPAIR_CANDIDATES = 8;
export const MAX_SPACING_REPAIR_INPUT_CHARS = 12000;

export type SpacingRepairOption = { id: string; text: string };
export type SpacingRepairCandidate = {
  page: number;
  questionNumber: number;
  prompt: string;
  options: SpacingRepairOption[];
};
export type SpacingRepairResult = SpacingRepairCandidate & {
  index: number;
  confidence: number;
  safeToRepair: boolean;
  reason: string;
};

const OPTION_ID_PATTERN = /^[a-f]$/;
const FUNCTION_WORDS = new Set([
  "a", "à", "o", "e", "as", "os", "de", "do", "da", "dos", "das", "em", "no", "na",
  "nos", "nas", "ao", "aos", "se", "me", "te", "lhe", "lhes", "um", "uma", "uns", "umas",
  "que", "por", "para", "pelo", "pela", "pelos", "pelas", "com", "sem", "sob", "sobre",
  "entre", "após", "antes", "num", "numa", "nuns", "numas", "é", "são",
  "ser", "estar", "ter", "haver", "foi", "foram", "era", "eram", "seja", "sejam", "sido"
]);
const SHORT_JOIN_WORDS = new Set([
  "a", "à", "o", "e", "as", "os", "de", "do", "da", "dos", "das", "em", "no", "na",
  "nos", "nas", "ao", "aos", "se", "me", "te", "lhe", "lhes", "um", "uma", "uns", "umas",
  "que", "por", "para", "pelo", "pela", "pelos", "com", "sem", "sob", "sobre", "entre",
  "após", "antes", "num", "numa", "nuns", "numas", "foi"
]);
const DOMAIN_WORDS = new Set([
  "custodiado", "custodiada", "custodiados", "custodiadas", "multiversão",
  "retrocompatibilidade", "autoidentificação", "odontolegal", "autolesão",
  "cacheamento", "quiritariedade", "service"
]);

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null;
}

function validOptions(value: unknown): value is SpacingRepairOption[] {
  if (!Array.isArray(value) || value.length < 2 || value.length > 6) return false;
  const ids = value.map((option) => {
    const row = asRecord(option);
    return typeof row?.id === "string" ? row.id.toLowerCase() : "";
  });
  const textsValid = value.every((option) => {
    const row = asRecord(option);
    return typeof row?.text === "string" && row.text.trim().length >= 2 && row.text.length <= 5000;
  });
  const sequential = ids.every((id, index) => id === String.fromCharCode(97 + index));
  const trueFalse = ids.join(",") === "c,e";
  return textsValid && ids.every((id) => OPTION_ID_PATTERN.test(id))
    && new Set(ids).size === ids.length && (sequential || trueFalse);
}

export function validateSpacingRepairRequest(input: unknown): {
  valid: boolean;
  errors: string[];
  questions: SpacingRepairCandidate[];
} {
  const errors: string[] = [];
  if (!Array.isArray(input) || input.length < 1 || input.length > MAX_SPACING_REPAIR_CANDIDATES) {
    return {
      valid: false,
      errors: [`A solicitação deve conter de 1 a ${MAX_SPACING_REPAIR_CANDIDATES} questões.`],
      questions: []
    };
  }

  const questions: SpacingRepairCandidate[] = [];
  let totalCharacters = 0;
  for (let index = 0; index < input.length; index += 1) {
    const row = asRecord(input[index]);
    const page = Number(row?.page);
    const questionNumber = Number(row?.questionNumber);
    const prompt = typeof row?.prompt === "string" ? row.prompt : "";
    const options = row?.options;
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(questionNumber) || questionNumber < 1) {
      errors.push(`Questão ${index + 1}: página ou número original inválido.`);
      continue;
    }
    if (prompt.trim().length < 20 || prompt.length > 5000) {
      errors.push(`Questão ${index + 1}: enunciado fora do limite.`);
      continue;
    }
    if (!validOptions(options)) {
      errors.push(`Questão ${index + 1}: sequência de alternativas inválida.`);
      continue;
    }
    totalCharacters += prompt.length + options.reduce((sum, option) => sum + option.text.length, 0);
    questions.push({
      page,
      questionNumber,
      prompt,
      options: options.map((option) => ({ id: option.id.toLowerCase(), text: option.text }))
    });
  }
  if (totalCharacters > MAX_SPACING_REPAIR_INPUT_CHARS) {
    errors.push(`O lote excede o limite de ${MAX_SPACING_REPAIR_INPUT_CHARS} caracteres.`);
  }
  if (questions.length !== input.length) errors.push("Uma ou mais questões não passaram pela validação estrutural.");
  return { valid: errors.length === 0, errors, questions: errors.length ? [] : questions };
}

function dictionaryHasWord(value: string, lexicon: Set<string>): boolean {
  const word = value.normalize("NFC").toLocaleLowerCase("pt-BR");
  if (FUNCTION_WORDS.has(word) || DOMAIN_WORDS.has(word) || lexicon.has(word)) return true;

  const variants: string[] = [];
  const genderVariants: Array<[string, string]> = [
    ["oras", "or"], ["ora", "or"], ["eiras", "eiro"], ["eira", "eiro"],
    ["ivas", "ivo"], ["iva", "ivo"], ["osas", "oso"], ["osa", "oso"],
    ["icas", "ico"], ["ica", "ico"], ["árias", "ário"], ["ária", "ário"]
  ];
  for (const [ending, replacement] of genderVariants) {
    if (word.endsWith(ending)) variants.push(word.slice(0, -ending.length) + replacement);
  }
  if (word.endsWith("mente")) {
    const root = word.slice(0, -5);
    variants.push(root);
    if (root.endsWith("ada")) variants.push(root.slice(0, -3) + "ado");
    if (root.endsWith("ida")) variants.push(root.slice(0, -3) + "ido");
    if (root.endsWith("osa")) variants.push(root.slice(0, -3) + "oso");
    if (root.endsWith("ica")) variants.push(root.slice(0, -3) + "ico");
  }
  if (word.endsWith("eia")) variants.push(word.slice(0, -3) + "eu");
  if (word.endsWith("a")) variants.push(word.slice(0, -1) + "o");
  if (word.endsWith("idades")) variants.push(word.slice(0, -1));
  if (word.endsWith("idade")) variants.push(word.slice(0, -5));
  if (word.endsWith("ções")) variants.push(word.slice(0, -3) + "ção");
  else if (word.endsWith("ões")) variants.push(word.slice(0, -3) + "ão");
  if (word.endsWith("ães")) variants.push(word.slice(0, -3) + "ão");
  if (word.endsWith("ens")) variants.push(word.slice(0, -3) + "em");
  if (word.endsWith("adas")) variants.push(word.slice(0, -4) + "ado");
  if (word.endsWith("idas")) variants.push(word.slice(0, -4) + "ido");
  if (word.endsWith("ada")) variants.push(word.slice(0, -3) + "ado");
  if (word.endsWith("ida")) variants.push(word.slice(0, -3) + "ido");
  if (word.endsWith("is")) variants.push(word.slice(0, -2) + "l");
  if (word.endsWith("es")) variants.push(word.slice(0, -2));
  if (word.endsWith("s")) variants.push(word.slice(0, -1));
  if (word.endsWith("as")) variants.push(word.slice(0, -2) + "ado", word.slice(0, -2) + "ido");
  if (word.endsWith("os")) variants.push(word.slice(0, -2) + "a");
  return variants.some((variant) => lexicon.has(variant));
}

function uniquePortugueseSegmentation(value: string, lexicon: Set<string>): string[] | null {
  const word = value.normalize("NFC").toLocaleLowerCase("pt-BR");
  if (word.length < 6 || dictionaryHasWord(word, lexicon)) return null;
  if (/\d|[_./:#@]/u.test(word) || /[a-zà-ÿ][A-ZÀ-Þ]/u.test(value)) return null;

  const paths: string[][][] = Array.from({ length: word.length + 1 }, () => []);
  paths[0] = [[]];
  for (let start = 0; start < word.length; start += 1) {
    if (!paths[start].length) continue;
    for (const path of paths[start]) {
      for (let end = start + 1; end <= Math.min(word.length, start + 24); end += 1) {
        const part = word.slice(start, end);
        if (part.length === 1 && !FUNCTION_WORDS.has(part)) continue;
        if (!dictionaryHasWord(part, lexicon)) continue;
        if (paths[end].length < 80) paths[end].push([...path, part]);
      }
    }
  }

  const candidates = paths[word.length].filter((parts) => {
    const contentWords = parts.filter((part) => !FUNCTION_WORDS.has(part));
    const allContentWordsLookComplete = contentWords.every((part) => part.length >= 4);
    const hasShortFunctionWord = parts.some((part) => SHORT_JOIN_WORDS.has(part));
    const hasBrokenWordBoundary = parts.some((part, index) =>
      index < parts.length - 1 && dictionaryHasWord(part + parts[index + 1], lexicon)
    );
    if (hasBrokenWordBoundary) return false;
    const longJoin = word.length >= 14 && allContentWordsLookComplete
      && contentWords.length >= 2 && hasShortFunctionWord;
    const twoWordJoin = word.length >= 13 && parts.length === 2
      && contentWords.length === 2 && contentWords.every((part) => part.length >= 5);
    const shortJoin = word.length <= 13 && parts.length <= 3
      && contentWords.length === 1 && contentWords[0].length >= 4 && hasShortFunctionWord;
    return longJoin || twoWordJoin || shortJoin;
  });
  const unique = new Map(candidates.map((parts) => [parts.join("|"), parts]));
  if (unique.size !== 1) return null;
  return [...unique.values()][0];
}

function repairText(value: string, lexicon: Set<string>): {
  text: string;
  changed: boolean;
  unresolved: string[];
} {
  const source = String(value ?? "");
  const unresolved: string[] = [];
  let changed = false;
  let text = source.replace(/https?:\/\/[^\s]+|\x60[^\x60]*\x60|\p{L}+/gu, (token) => {
    if (/^https?:\/\//iu.test(token) || token.startsWith("`")) return token;
    const parts = uniquePortugueseSegmentation(token, lexicon);
    if (!parts) {
      // A long unfamiliar token is not split by guesswork.
      if (token.length >= 14 && !dictionaryHasWord(token, lexicon) && !/[a-zà-ÿ][A-ZÀ-Þ]/u.test(token)) {
        unresolved.push(token);
      }
      return token;
    }
    const characters = Array.from(token);
    let cursor = 0;
    const preserved = parts.map((part) => {
      const length = Array.from(part).length;
      const segment = characters.slice(cursor, cursor + length).join("");
      cursor += length;
      return segment;
    });
    if (cursor !== characters.length) {
      unresolved.push(token);
      return token;
    }
    changed = true;
    return preserved.join(" ");
  });

  const punctuationFixed = text
    .replace(/([,;:!?])(?=\p{L})/gu, "$1 ")
    .replace(/([.!?])(?=\p{Lu}\p{Ll})/gu, "$1 ");
  if (punctuationFixed !== text) changed = true;
  text = punctuationFixed;
  return { text, changed, unresolved };
}

const stripWhitespace = (value: string) => String(value ?? "").replace(/\s+/gu, "");

function repairSegment(value: string, lexicon: Set<string>) {
  const initial = repairText(value, lexicon);
  const suspiciousRemaining = findConcatenatedWords(initial.text, lexicon);
  const punctuationRemaining = hasMissingSpacesAfterPunctuation(initial.text);
  const contentPreserved = stripWhitespace(value) === stripWhitespace(initial.text);
  const safe = initial.changed && initial.unresolved.length === 0
    && suspiciousRemaining.length === 0 && !punctuationRemaining && contentPreserved;
  return {
    text: safe ? initial.text : value,
    safe,
    reason: safe
      ? "Radar AI restaurou separações únicas confirmadas pelo léxico pt-BR e preservou todos os caracteres não brancos."
      : "A segmentação não foi inequívoca ou ainda há suspeita de espaçamento; encaminhada para revisão humana."
  };
}

function findConcatenatedWords(value: string, lexicon: Set<string>): string[] {
  const words = String(value ?? "").replace(/https?:\/\/[^\s]+/giu, " ").match(/\p{L}+/gu) || [];
  return words.filter((word) => Boolean(uniquePortugueseSegmentation(word, lexicon)));
}

function hasMissingSpacesAfterPunctuation(value: string): boolean {
  const text = String(value ?? "").replace(/https?:\/\/[^\s]+/giu, " ");
  return /[,;:!?](?=\p{L})/u.test(text) || /[.!?](?=\p{Lu}\p{Ll})/u.test(text);
}

export function repairSpacingCandidates(
  candidates: SpacingRepairCandidate[],
  lexicon: Set<string>
): { repairs: SpacingRepairResult[]; repairedCount: number } {
  const repairs: SpacingRepairResult[] = candidates.map((candidate, index) => {
    const prompt = repairSegment(candidate.prompt, lexicon);
    const options = candidate.options.map((option) => ({
      id: option.id,
      ...repairSegment(option.text, lexicon)
    }));
    const safeToRepair = prompt.safe && options.every((option) => option.safe || (
      !option.text || (option.text === candidate.options.find((item) => item.id === option.id)?.text)
        && !findConcatenatedWords(option.text, lexicon).length
        && !hasMissingSpacesAfterPunctuation(option.text)
    ));
    const repairedOptions = options.map((option) => ({
      id: option.id,
      text: safeToRepair ? option.text : candidate.options.find((item) => item.id === option.id)?.text || option.text
    }));
    const hasAnyChange = prompt.text !== candidate.prompt
      || repairedOptions.some((option, optionIndex) => option.text !== candidate.options[optionIndex]?.text);
    const safe = safeToRepair && hasAnyChange;
    return {
      index,
      page: candidate.page,
      questionNumber: candidate.questionNumber,
      prompt: safe ? prompt.text : candidate.prompt,
      options: safe ? repairedOptions : candidate.options,
      confidence: safe ? 99 : 0,
      safeToRepair: safe,
      reason: safe
        ? "Correção determinística do Radar AI: apenas espaços foram restaurados por segmentação lexical inequívoca."
        : "Não foi possível determinar todas as fronteiras com segurança; revisão humana necessária."
    };
  });
  return { repairs, repairedCount: repairs.filter((repair) => repair.safeToRepair).length };
}
