#!/usr/bin/env node
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtemp, open, readFile, rm, writeFile } from "node:fs/promises";
import { constants as fsConstants, existsSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isTrustedOfficialUrl } from "../src/lib/official-sources.js";
import { buildExamIngestionQualityReview } from "./exam-ingestion-quality.mjs";

export const MAX_PDF_BYTES = 25 * 1024 * 1024;
export const MAX_PDF_PAGES = 300;
export const MAX_OCR_PAGES = 120;
export const MAX_BARE_QUESTION_LOOKAHEAD_LINES = 180;
const RIGHTS_BASES = new Set([
  "official_publication", "public_domain", "permission_granted", "cc_by", "cc_by_sa", "other_reviewed"
]);

const PT_BR_DICTIONARY_FILES = [
  ...Array.from({ length: 4 }, (_, index) => `./dictionaries/pt-br-lexicon-${index + 1}.txt`),
  ...Array.from({ length: 6 }, (_, index) => `./dictionaries/pt-br-conjugations-${index + 1}.txt`),
  "./dictionaries/pt-br-municipalities.txt"
];
const PT_BR_FUNCTION_WORDS = new Set([
  "a", "à", "o", "e", "as", "os", "de", "do", "da", "dos", "das", "em", "no", "na",
  "nos", "nas", "ao", "aos", "se", "me", "te", "lhe", "lhes", "um", "uma", "uns", "umas",
  "que", "por", "para", "pelo", "pela", "pelos", "pelas", "com", "sem", "sob", "sobre",
  "entre", "após", "antes", "num", "numa", "nuns", "numas", "é", "são",
  "ser", "estar", "ter", "haver", "foi", "foram", "era", "eram", "seja", "sejam", "sido"
]);
const PT_BR_SHORT_JOIN_WORDS = new Set([
  "a", "à", "o", "e", "as", "os", "de", "do", "da", "dos", "das", "em", "no", "na",
  "nos", "nas", "ao", "aos", "se", "me", "te", "lhe", "lhes", "um", "uma", "uns", "umas",
  "que", "por", "para", "pelo", "pela", "pelos", "pelas", "com", "sem", "sob", "sobre",
  "entre", "após", "antes", "num", "numa", "nuns", "numas", "foi"
]);
const PT_BR_DOMAIN_WORDS = new Set(
  readFileSync(new URL("./dictionaries/pt-br-domain-terms.txt", import.meta.url), "utf8")
    .split(/\r?\n/).map(word => word.normalize("NFC").toLocaleLowerCase("pt-BR").trim()).filter(Boolean)
);
const PT_BR_DICTIONARY = new Set([
  ...PT_BR_FUNCTION_WORDS,
  ...PT_BR_DOMAIN_WORDS,
  ...PT_BR_DICTIONARY_FILES.flatMap(file => readFileSync(new URL(file, import.meta.url), "utf8")
    .split(/\r?\n/)
    .map(word => word.normalize("NFC").toLocaleLowerCase("pt-BR").trim())
    .filter(Boolean))
]);
const PT_BR_SEGMENTATION_CACHE = new Map();

function portugueseDictionaryWordInfo(value) {
  const word = String(value || "").normalize("NFC").toLocaleLowerCase("pt-BR");
  if (PT_BR_DICTIONARY.has(word)) return { exact: true };

  const variants = [];
  // Flexões regulares só são aceitas se a forma-base constar do léxico.
  // Exemplos: examinadora -> examinador; brasileira -> brasileiro;
  // concomitantemente -> concomitante; longitudinalidades -> longitudinalidade.
  const genderVariants = [
    ["oras", "or"], ["ora", "or"],
    ["eiras", "eiro"], ["eira", "eiro"],
    ["ivas", "ivo"], ["iva", "ivo"],
    ["osas", "oso"], ["osa", "oso"],
    ["icas", "ico"], ["ica", "ico"],
    ["árias", "ário"], ["ária", "ário"]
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

  return variants.some(variant => PT_BR_DICTIONARY.has(variant)) ? { exact: false } : null;
}

export function findPortugueseDictionarySegmentation(value) {
  const word = String(value || "").normalize("NFC").toLocaleLowerCase("pt-BR");
  if (word.length < 6 || portugueseDictionaryWordInfo(word)) return null;
  if (PT_BR_SEGMENTATION_CACHE.has(word)) return PT_BR_SEGMENTATION_CACHE.get(word);

  // URLs, hashes and code identifiers are not natural-language words.
  if (/\d|[_./:#@]/u.test(word)) {
    PT_BR_SEGMENTATION_CACHE.set(word, null);
    return null;
  }

  const paths = Array.from({ length: word.length + 1 }, () => []);
  paths[0] = [[]];
  for (let start = 0; start < word.length; start += 1) {
    if (!paths[start].length) continue;
    for (const path of paths[start]) {
      for (let end = start + 1; end <= Math.min(word.length, start + 24); end += 1) {
        const part = word.slice(start, end);
        if (part.length === 1 && !PT_BR_FUNCTION_WORDS.has(part)) continue;
        if (!portugueseDictionaryWordInfo(part)) continue;
        if (paths[end].length < 80) paths[end].push([...path, part]);
      }
    }
  }

  const candidates = paths[word.length].filter(parts => {
    const contentWords = parts.filter(part => !PT_BR_FUNCTION_WORDS.has(part));
    const allContentWordsLookComplete = contentWords.every(part => part.length >= 4);
    const hasShortFunctionWord = parts.some(part => PT_BR_SHORT_JOIN_WORDS.has(part));
    const hasBrokenWordBoundary = parts.some((part, index) =>
      index < parts.length - 1 && portugueseDictionaryWordInfo(part + parts[index + 1])
    );
    if (hasBrokenWordBoundary) return false;
    const longJoin = word.length >= 14 && allContentWordsLookComplete
      && contentWords.length >= 2 && hasShortFunctionWord;
    const twoWordJoin = word.length >= 13 && parts.length === 2
      && contentWords.length === 2 && contentWords.every(part => part.length >= 5);
    const shortJoin = word.length <= 13 && parts.length <= 3
      && contentWords.length === 1 && contentWords[0].length >= 4 && hasShortFunctionWord;
    return longJoin || twoWordJoin || shortJoin;
  });
  candidates.sort((left, right) => {
    const score = parts => parts.reduce((total, part) => {
      if (PT_BR_FUNCTION_WORDS.has(part)) return total + 2.2;
      return total + (part.length >= 5 ? 2.2 : part.length >= 3 ? -0.5 : -1.5) - 0.8;
    }, 0);
    return score(right) - score(left);
  });
  const result = candidates[0] || null;
  PT_BR_SEGMENTATION_CACHE.set(word, result);
  return result;
}

export function hasMissingSpacesAfterPunctuation(value) {
  const prose = String(value ?? "")
    .replace(/https?:\/\/\S+/giu, " ")
    .replace(/`[^`]*`/gu, " ");
  return /[,;:!?](?=\p{L})/u.test(prose) || /[.!?](?=\p{Lu}\p{Ll})/u.test(prose);
}

function isLikelyConcatenatedPortugueseWord(value) {
  const word = String(value || "");
  if (word.length < 6) return false;
  // Preserve camelCase identifiers, acronyms and technical code fragments.
  if (/[a-zà-ÿ][A-ZÀ-Þ]/u.test(word)) return false;
  const segmentation = findPortugueseDictionarySegmentation(word);
  return Boolean(segmentation && (word.length >= 14 || segmentation.length >= 2));
}

export function formatChemicalFormulaText(value) {
  const subscript = digits => String(digits).replace(/[0-9]/g, digit => "₀₁₂₃₄₅₆₇₈₉"[Number(digit)]);
  return String(value ?? "")
    .replace(/([A-Z][a-z]?)(\d+)|\)(\d+)/g, (match, element, elementCount, groupCount) =>
      element ? element + subscript(elementCount) : ")" + subscript(groupCount)
    )
    .replace(/(?<=[A-Za-z0-9₀-₉])\.(?=\d+[A-Z])/g, "·");
}

export function normalizeQuestionText(value) {
  return String(value ?? "")
    .normalize("NFKC")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function measureTextSpacing(value) {
  const text = String(value ?? "").normalize("NFC");
  const words = text.match(/\p{L}+/gu) || [];
  const letterCount = (text.match(/\p{L}/gu) || []).length;
  const spaceCount = (text.match(/\s/gu) || []).length;
  const lengths = words.map(word => [...word].length);
  const longWordCount = lengths.filter(length => length >= 18).length;
  const veryLongWordCount = lengths.filter(length => length >= 28).length;
  const averageWordLength = words.length ? letterCount / words.length : 0;
  const spaceRatio = letterCount ? spaceCount / letterCount : 0;
  const proseForSpacing = text.replace(/https?:\/\/\S+/giu, " ").replace(/`[^`]*`/gu, " ");
  const proseWords = proseForSpacing.match(/\p{L}+/gu) || [];
  const joinedWordExamples = proseWords.filter(isLikelyConcatenatedPortugueseWord).slice(0, 12);
  const joinedWordMarkers = joinedWordExamples.length;
  return {
    letterCount, wordCount: words.length, spaceCount, spaceRatio, averageWordLength,
    longWordCount, veryLongWordCount, joinedWordMarkers, joinedWordExamples
  };
}

export function countQuestionNumberSequenceAnomalies(questions = []) {
  const numbers = (Array.isArray(questions) ? questions : [])
    .map(question => Number(question?.source_question_number ?? question?.questionNumber ?? question?.number))
    .filter(number => Number.isInteger(number) && number > 0);
  let anomalies = 0;
  for (let index = 1; index < numbers.length; index += 1) {
    const previous = numbers[index - 1];
    const current = numbers[index];
    const outOfOrder = previous >= 10 && current >= 10 && current <= previous;
    const likelyTruncatedLeadingDigit = previous >= 10 && current <= 9
      && (previous + 1) % 10 === current;
    if (outOfOrder || likelyTruncatedLeadingDigit) anomalies += 1;
  }
  return anomalies;
}

export function selectBestImageOcrPass(candidates = [], questionFormat = "multiple_choice", { maxQuestionNumber = null } = {}) {
  const valid = (Array.isArray(candidates) ? candidates : [])
    .filter(candidate => candidate && typeof candidate.text === "string")
    .map(candidate => {
      // Confidence alone favors OCR passes that omit or merge question structure.
      // Rank structurally complete passes first, then prefer a monotonic question
      // sequence before using confidence as the tie-breaker.
      const diagnostics = [];
      const textForStructure = candidate.circledOptionReconstruction === true
        ? candidate.text
        : candidate.layoutText || candidate.text;
      const parsed = parseExamPages(
        [{ page: 1, text: textForStructure }],
        "0".repeat(64),
        { questionFormat, maxQuestionNumber, diagnostics }
      );
      const optionCount = parsed.reduce((sum, question) => sum + (question.options?.length || 0), 0);
      return {
        ...candidate,
        text: textForStructure,
        rawText: candidate.text,
        structuralQuestionCount: parsed.length,
        structuralOptionCount: optionCount,
        questionNumberSequenceAnomalies: countQuestionNumberSequenceAnomalies(parsed)
      };
    })
    .sort((left, right) =>
      Number(right.structuralQuestionCount || 0) - Number(left.structuralQuestionCount || 0)
      || Number(right.structuralOptionCount || 0) - Number(left.structuralOptionCount || 0)
      || Number(left.questionNumberSequenceAnomalies || 0) - Number(right.questionNumberSequenceAnomalies || 0)
      || Number(right.meanConfidence || 0) - Number(left.meanConfidence || 0)
      || Number(right.words || 0) - Number(left.words || 0)
    );
  return valid[0] || {
    text: "", meanConfidence: 0, words: 0, psm: null,
    structuralQuestionCount: 0, structuralOptionCount: 0, questionNumberSequenceAnomalies: 0
  };
}

export function reconstructTesseractColumns(wordLines, pageWidth = 0, boundaryHint = null) {
  const lines = (Array.isArray(wordLines) ? wordLines : [])
    .map(line => (Array.isArray(line) ? line : []).filter(word => Number.isFinite(word.left) && Number.isFinite(word.width) && String(word.text || "").trim())
      .sort((a, b) => a.left - b.left))
    .filter(line => line.length > 0);
  const gaps = [];
  for (const line of lines) {
    for (let index = 1; index < line.length; index += 1) {
      const previous = line[index - 1], current = line[index];
      const gap = current.left - (previous.left + previous.width);
      const averageWidth = (previous.width + current.width) / 2;
      if (gap >= Math.max(36, averageWidth * 2.4)) {
        gaps.push({ center: (previous.left + previous.width + current.left) / 2, gap, lineIndex: lines.indexOf(line) });
      }
    }
  }
  let boundary = Number.isFinite(boundaryHint) ? boundaryHint : null;
  let distinctLines = new Set();
  if (boundary === null && gaps.length >= 3) {
    const sortedCenters = gaps.map(item => item.center).sort((a, b) => a - b);
    const candidateBoundary = sortedCenters[Math.floor(sortedCenters.length / 2)];
    const tolerance = Math.max(24, pageWidth * 0.07);
    const consistent = gaps.filter(item => Math.abs(item.center - candidateBoundary) <= tolerance);
    distinctLines = new Set(consistent.map(item => item.lineIndex));
    if (distinctLines.size >= 3 && (!pageWidth || (candidateBoundary >= pageWidth * 0.28 && candidateBoundary <= pageWidth * 0.72))) boundary = candidateBoundary;
  }
  // Tesseract sometimes emits each column as a separate line/block, so no TSV
  // line contains a large horizontal gap. In that case, use the global x-center
  // distribution only when it yields two substantial clusters separated by a gutter.
  if (boundary === null && pageWidth > 0) {
    const centers = lines.flat().map(word => word.left + word.width / 2).sort((a, b) => a - b);
    let largestGap = 0, clusterBoundary = null, splitIndex = -1;
    for (let index = 1; index < centers.length; index += 1) {
      const gap = centers[index] - centers[index - 1];
      if (gap > largestGap) { largestGap = gap; clusterBoundary = (centers[index] + centers[index - 1]) / 2; splitIndex = index; }
    }
    if (splitIndex >= 12 && centers.length - splitIndex >= 12 && largestGap >= Math.max(80, pageWidth * 0.12)
      && clusterBoundary >= pageWidth * 0.28 && clusterBoundary <= pageWidth * 0.72) {
      boundary = clusterBoundary;
      distinctLines = new Set(lines.flat().filter(word => Math.abs(word.left + word.width / 2 - boundary) < largestGap / 2).map(word => word.top));
    }
  }
  if (boundary === null) return { text: lines.map(line => line.map(word => word.text).join(" ")).join("\n").trim(), split: false, boundary: null, votes: distinctLines.size };
  const left = [], right = [];
  const leftLines = [], rightLines = [];
  for (const line of lines) {
    const leftWords = line.filter(word => word.left + word.width / 2 < boundary);
    const rightWords = line.filter(word => word.left + word.width / 2 >= boundary);
    if (leftWords.length) leftLines.push({ top: Math.min(...leftWords.map(word => word.top)), text: leftWords.map(word => word.text).join(" ") });
    if (rightWords.length) rightLines.push({ top: Math.min(...rightWords.map(word => word.top)), text: rightWords.map(word => word.text).join(" ") });
  }
  leftLines.sort((a,b)=>a.top-b.top); rightLines.sort((a,b)=>a.top-b.top);
  left.push(...leftLines.map(line=>line.text)); right.push(...rightLines.map(line=>line.text));
  const text = left.join("\n").trim() + "\n\n" + right.join("\n").trim();
  return { text, split: true, boundary, votes: distinctLines.size };
}

/**
 * Removes oversized section-title lines (for example "Legislação Acerca de ...")
 * from a Tesseract TSV. In a column crop the page header is cut away, so a title
 * printed at the top of the next column would otherwise be appended to the last
 * alternative of the previous question. Lines are compared with the page's own
 * median line height; the removed text is returned so it stays auditable.
 */
export function filterOversizedHeadingLines(tsv, minRatio = 1.4) {
  const rows = String(tsv || "").split(/\r?\n/);
  const header = rows[0];
  const lineHeights = new Map();
  const parsedRows = rows.slice(1).map(rawLine => {
    const columns = rawLine.split("\t");
    if (columns.length < 12 || columns[0] !== "5" || !String(columns.slice(11).join("\t")).trim()) return { rawLine, key: null };
    const height = Number(columns[9]);
    const key = [columns[2], columns[3], columns[4]].join(":");
    if (Number.isFinite(height) && height > 0) {
      if (!lineHeights.has(key)) lineHeights.set(key, []);
      lineHeights.get(key).push(height);
    }
    return { rawLine, key, word: String(columns.slice(11).join("\t")).trim() };
  });
  const lineWords = new Map();
  for (const row of parsedRows) {
    if (!row.key || !row.word) continue;
    if (!lineWords.has(row.key)) lineWords.set(row.key, []);
    lineWords.get(row.key).push(row.word);
  }
  const questionMarkerLines = new Set(
    [...lineWords.entries()]
      .filter(([, words]) => {
        const lineText = words.join(" ");
        return Number(parseQuestionStart(lineText, "multiple_choice")?.number) > 0
          || Number(parseQuestionStart(lineText, "true_false")?.number) > 0;
      })
      .map(([key]) => key)
  );
  const median = values => {
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  const medians = new Map([...lineHeights.entries()].map(([key, values]) => [key, median(values)]));
  if (medians.size < 8) return { tsv, removedLines: [] };
  const bodyHeight = median([...medians.values()]);
  const heading = new Set(
    [...medians.entries()]
      .filter(([key, value]) => value >= bodyHeight * minRatio && !questionMarkerLines.has(key))
      .map(([key]) => key)
  );
  if (!heading.size || heading.size > Math.max(3, Math.floor(medians.size * 0.1))) return { tsv, removedLines: [] };
  const removed = new Map();
  const kept = parsedRows.filter(row => {
    if (!row.key || !heading.has(row.key)) return true;
    if (!removed.has(row.key)) removed.set(row.key, []);
    removed.get(row.key).push(row.word);
    return false;
  });
  return {
    tsv: [header, ...kept.map(row => row.rawLine)].join("\n"),
    removedLines: [...removed.values()].map(words => words.join(" "))
  };
}

export function parseTesseractTsv(tsv) {
  const lines = new Map();
  const confidences = [];
  const wordsByLine = new Map();
  let pageWidth = 0;
  for (const rawLine of String(tsv || "").split(/\r?\n/).slice(1)) {
    const columns = rawLine.split("\t");
    if (columns.length < 12 || columns[0] !== "5") continue;
    const confidence = Number(columns[10]);
    const word = String(columns.slice(11).join("\t") || "").trim();
    if (!word || !Number.isFinite(confidence) || confidence < 0) continue;
    const left = Number(columns[6]), top = Number(columns[7]), width = Number(columns[8]), height = Number(columns[9]);
    if (![left, top, width, height].every(Number.isFinite)) continue;
    const key = [columns[2], columns[3], columns[4]].join(":");
    if (!lines.has(key)) lines.set(key, []);
    lines.get(key).push(word);
    if (!wordsByLine.has(key)) wordsByLine.set(key, []);
    wordsByLine.get(key).push({ text: word, left, top, width, height });
    confidences.push(confidence);
    pageWidth = Math.max(pageWidth, left + width);
  }
  const text = [...lines.values()].map(words => words.join(" ")).join("\n").trim();
  const layout = reconstructTesseractColumns([...wordsByLine.values()], pageWidth);
  const meanConfidence = confidences.length
    ? Math.round(confidences.reduce((sum, value) => sum + value, 0) / confidences.length * 100) / 100
    : 0;
  return { text, layoutText: layout.split ? layout.text : text, layoutSplit: layout.split, layoutBoundary: layout.boundary, layoutVotes: layout.votes, meanConfidence, words: confidences.length };
}

/**
 * Rebuild physical OCR rows from word coordinates and insert only explicitly
 * recognized A-E glyphs read from verified circular option markers.
 *
 * Tesseract paragraph/line identifiers can interleave newspaper-style columns.
 * Geometry is used here only to restore row order; it does not edit word text.
 */
export function reconstructTesseractTextWithCircledMarkers(tsv, markers = []) {
  const words = [];
  let pageWidth = 0;
  for (const rawLine of String(tsv || "").split(/\r?\n/u).slice(1)) {
    const columns = rawLine.split("\t");
    if (columns.length < 12 || columns[0] !== "5") continue;
    const text = String(columns.slice(11).join("\t") || "").trim();
    const left = Number(columns[6]);
    const top = Number(columns[7]);
    const width = Number(columns[8]);
    const height = Number(columns[9]);
    const confidence = Number(columns[10]);
    if (!text || ![left, top, width, height, confidence].every(Number.isFinite)) continue;
    if (left < 0 || top < 0 || width <= 0 || height <= 0 || confidence < 0) continue;
    words.push({ text, left, top, width, height, confidence });
    pageWidth = Math.max(pageWidth, left + width);
  }

  const acceptedMarkers = [];
  for (const marker of Array.isArray(markers) ? markers : []) {
    const label = String(marker?.label || "").toUpperCase();
    const left = Number(marker?.left);
    const top = Number(marker?.top);
    const width = Number(marker?.width);
    const height = Number(marker?.height);
    if (!/^[A-E]$/u.test(label)
      || ![left, top, width, height].every(Number.isFinite)
      || left < 0 || top < 0 || width < 12 || height < 12) continue;

    acceptedMarkers.push({ text: "[" + label + "]", left, top, width, height, confidence: 100, marker: true });
  }

  const markerLanes = [];
  const orderedMarkers = [...acceptedMarkers].sort(
    (left, right) => left.left + left.width / 2 - (right.left + right.width / 2)
  );
  const laneTolerance = Math.max(24, pageWidth * 0.015);
  for (const marker of orderedMarkers) {
    const center = marker.left + marker.width / 2;
    const lane = markerLanes[markerLanes.length - 1];
    const laneCenter = lane?.length
      ? lane.reduce((sum, item) => sum + item.left + item.width / 2, 0) / lane.length
      : null;
    if (lane && Math.abs(center - laneCenter) <= laneTolerance) lane.push(marker);
    else markerLanes.push([marker]);
  }
  const stableMarkerLanes = markerLanes.filter(lane => lane.length >= 3);
  const median = values => {
    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2
      ? sorted[middle]
      : (sorted[middle - 1] + sorted[middle]) / 2;
  };
  let markerColumnBoundary = null;
  if (stableMarkerLanes.length === 2) {
    const [leftLane, rightLane] = stableMarkerLanes;
    const leftAnchor = median(leftLane.map(marker => marker.left + marker.width / 2));
    const rightAnchor = median(rightLane.map(marker => marker.left + marker.width / 2));
    const rightMarkerLeft = median(rightLane.map(marker => marker.left));
    const rightMarkerWidth = median(rightLane.map(marker => marker.width));
    const candidate = rightMarkerLeft - rightMarkerWidth - 2;
    // The right-column option circles are printed just inside the central gutter.
    // Use their verified geometry instead of a misleading gap between OCR words.
    if (leftAnchor < pageWidth * 0.40
      && rightAnchor > pageWidth * 0.45
      && candidate >= pageWidth * 0.42
      && candidate <= pageWidth * 0.65) {
      markerColumnBoundary = candidate;
    }
  }

  const medianMarkerWidth = acceptedMarkers.length
    ? median(acceptedMarkers.map(marker => marker.width))
    : 0;
  const medianMarkerHeight = acceptedMarkers.length
    ? median(acceptedMarkers.map(marker => marker.height))
    : 0;
  let discardedMarkerOverlapWords = 0;
  let discardedMultiMarkerArtifacts = 0;
  let discardedBoundaryRuleGlyphs = 0;
  const retainedWords = words.filter(word => {
    const overlapsMarkerGlyph = acceptedMarkers.some(marker => {
      const overlapWidth = Math.max(0, Math.min(word.left + word.width, marker.left + marker.width + 1)
        - Math.max(word.left, marker.left - 1));
      const overlapHeight = Math.max(0, Math.min(word.top + word.height, marker.top + marker.height + 1)
        - Math.max(word.top, marker.top - 1));
      const markerCoverage = overlapWidth * overlapHeight / (marker.width * marker.height);
      return markerCoverage >= 0.5
        && word.width <= marker.width * 2.2
        && word.height <= marker.height * 2.2;
    });
    if (overlapsMarkerGlyph) {
      discardedMarkerOverlapWords += 1;
      return false;
    }

    // A single OCR token spanning several vertically stacked circles is a layout
    // artifact, not a recoverable option label. Remove it; the verified glyphs
    // below remain the only source of A-E labels.
    if (medianMarkerHeight > 0
      && word.width <= Math.max(48, medianMarkerWidth * 2.2)
      && word.height >= medianMarkerHeight * 1.6) {
      const overlappingMarkers = acceptedMarkers.filter(marker => {
        const overlapWidth = Math.max(0, Math.min(word.left + word.width, marker.left + marker.width)
          - Math.max(word.left, marker.left));
        const overlapHeight = Math.max(0, Math.min(word.top + word.height, marker.top + marker.height)
          - Math.max(word.top, marker.top));
        return overlapWidth / Math.min(word.width, marker.width) >= 0.5
          && overlapHeight / marker.height >= 0.5;
      });
      if (overlappingMarkers.length >= 2) {
        discardedMultiMarkerArtifacts += 1;
        return false;
      }
    }

    // Thin vertical ruling lines near the verified gutter or page edge are
    // sometimes OCR'd as the numeral "1"; they are not question markers.
    const text = String(word.text || "").trim();
    const centerX = word.left + word.width / 2;
    const nearGutter = markerColumnBoundary !== null
      && Math.abs(centerX - markerColumnBoundary) <= Math.max(12, pageWidth * 0.015);
    const nearRightEdge = pageWidth > 0
      && pageWidth - (word.left + word.width) <= Math.max(12, pageWidth * 0.015);
    if (/^[|Il1]$/u.test(text)
      && word.width <= 8
      && word.height >= 8
      && word.height <= 30
      && (nearGutter || nearRightEdge)) {
      discardedBoundaryRuleGlyphs += 1;
      return false;
    }
    return true;
  });
  const combined = [...retainedWords, ...acceptedMarkers];
  if (!combined.length) {
    return { text: "", layoutSplit: false, layoutBoundary: null, layoutVotes: 0, wordCount: 0, recognizedMarkerCount: 0 };
  }

  const sortedHeights = combined.map(word => word.height).sort((a, b) => a - b);
  const middle = Math.floor(sortedHeights.length / 2);
  const medianHeight = sortedHeights.length % 2
    ? sortedHeights[middle]
    : (sortedHeights[middle - 1] + sortedHeights[middle]) / 2;
  const rowTolerance = Math.max(7, Math.min(13, medianHeight * 0.48));
  const ordered = [...combined].sort((a, b) =>
    (a.top + a.height / 2) - (b.top + b.height / 2) || a.left - b.left
  );
  const rows = [];
  for (const word of ordered) {
    const centerY = word.top + word.height / 2;
    let best = null;
    let bestDistance = Number.POSITIVE_INFINITY;
    for (const row of rows) {
      const distance = Math.abs(centerY - row.centerY);
      if (distance <= rowTolerance && distance < bestDistance) {
        best = row;
        bestDistance = distance;
      }
    }
    if (!best) {
      rows.push({ centerY, centers: [centerY], words: [word] });
      continue;
    }
    best.words.push(word);
    best.centers.push(centerY);
    const sortedCenters = [...best.centers].sort((a, b) => a - b);
    const centerMiddle = Math.floor(sortedCenters.length / 2);
    best.centerY = sortedCenters.length % 2
      ? sortedCenters[centerMiddle]
      : (sortedCenters[centerMiddle - 1] + sortedCenters[centerMiddle]) / 2;
  }

  const wordLines = rows
    .sort((a, b) => a.centerY - b.centerY)
    .map(row => row.words.sort((a, b) => a.left - b.left));
  const layout = reconstructTesseractColumns(wordLines, pageWidth, markerColumnBoundary);
  const text = layout.split
    ? layout.text
    : wordLines.map(line => line.map(word => word.text).join(" ")).join("\n").trim();

  return {
    text,
    layoutSplit: layout.split,
    layoutBoundary: layout.boundary,
    layoutVotes: layout.votes,
    wordCount: combined.length,
    recognizedMarkerCount: acceptedMarkers.length,
    markerColumnBoundary,
    discardedMarkerOverlapWords,
    discardedMultiMarkerArtifacts,
    discardedBoundaryRuleGlyphs
  };
}

export function scoreTextSpacingQuality(value) {
  const metrics = measureTextSpacing(value);
  if (metrics.letterCount < 40 || !metrics.wordCount) return 0;
  let score = 100;
  score -= Math.max(0, metrics.averageWordLength - 5.2) * 8;
  score -= Math.min(36, metrics.longWordCount * 1.8 + metrics.veryLongWordCount * 5);
  score -= Math.min(30, metrics.joinedWordMarkers * 2.5);
  if (metrics.spaceRatio < 0.13) score -= (0.13 - metrics.spaceRatio) * 320;
  if (metrics.spaceRatio > 0.25) score -= (metrics.spaceRatio - 0.25) * 180;
  return Math.max(0, Math.round(score * 10) / 10);
}

const ENGLISH_FUNCTION_WORDS = new Set([
  "all", "a", "an", "and", "are", "as", "at", "be", "been", "being", "but", "by", "does",
  "for", "from", "had", "has", "have", "he", "her", "his", "in", "into",
  "is", "it", "its", "not", "of", "on", "or", "our", "she", "that", "the", "their",
  "there", "these", "they", "this", "those", "to", "was", "were", "what",
  "when", "which", "who", "with", "would", "you", "your"
]);

function isLikelyEnglishSpacingText(value) {
  const words = String(value ?? "").toLocaleLowerCase("en").match(/\p{L}+/gu) || [];
  if (words.length < 5) return false;
  const commonWords = words.filter(word => ENGLISH_FUNCTION_WORDS.has(word)).length;
  return commonWords >= 2 && commonWords / words.length >= 0.22;
}

export function hasSuspiciousWordSpacing(value, { englishContext = false } = {}) {
  if (hasMissingSpacesAfterPunctuation(value)) return true;
  const metrics = measureTextSpacing(value);
  // The Portuguese dictionary segmentation heuristic misclassifies legitimate
  // English exam text. Keep strong long-token checks, but do not split English
  // words using a Portuguese lexicon.
  if (englishContext || isLikelyEnglishSpacingText(value)) {
    return metrics.veryLongWordCount >= 1 || metrics.longWordCount >= 4;
  }
  const longConcatenatedToken = metrics.joinedWordExamples.some(word => [...word].length >= 18);
  if (longConcatenatedToken) return true;
  if (metrics.letterCount < 100 || metrics.wordCount < 8) return false;
  return metrics.veryLongWordCount >= 2
    || (metrics.veryLongWordCount >= 1 && metrics.joinedWordMarkers >= 1 && metrics.averageWordLength >= 5.4)
    || (metrics.longWordCount >= 4 && metrics.averageWordLength >= 5.4)
    || (metrics.joinedWordMarkers >= 3 && metrics.averageWordLength >= 5.4)
    || (metrics.joinedWordMarkers >= 2 && metrics.averageWordLength >= 4.5)
    || (metrics.spaceRatio < 0.095 && metrics.averageWordLength >= 5.5 && metrics.veryLongWordCount === 0)
    // Dense but well-spaced technical/legal alternatives are common in FGV
    // booklets. Keep this coarse density heuristic conservative; actual
    // concatenations are still caught by dictionary segmentation above.
    || (metrics.averageWordLength >= 5.7 && metrics.spaceRatio < 0.13
      && metrics.longWordCount >= 1 && metrics.veryLongWordCount === 0);
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function selectPdfOcrPages(pages = [], maxPages = MAX_OCR_PAGES) {
  const candidates = (Array.isArray(pages) ? pages : [])
    .filter(page => String(page?.text || "").replace(/\s/g, "").length < 40);
  const limit = Math.max(1, Math.min(MAX_PDF_PAGES, Number(maxPages) || MAX_OCR_PAGES));
  if (candidates.length <= limit) return candidates;
  if (limit === 1) return [candidates[0]];
  const indices = new Set(Array.from({ length: limit }, (_, index) =>
    Math.round(index * (candidates.length - 1) / (limit - 1))
  ));
  return [...indices].sort((a,b)=>a-b).map(index=>candidates[index]);
}

function parseQuestionStart(line, questionFormat = "multiple_choice") {
  const item = String(line).match(/^\s*ITEM\s+0*(\d{1,3})\s*[:.)-]?\s*(.*)$/iu);
  if (item) return { number: Number(item[1]), rest: item[2] || "", kind: "true_false", style: "item_marker" };
  const labelled = String(line).match(/^\s*QUEST(?:Ã|A)O(?:\s+N[º°.]?)?\s*0*(\d{1,3})\s*[:.)-]?\s*(.*)$/iu);
  if (labelled) return { number: Number(labelled[1]), rest: labelled[2] || "", kind: "multiple_choice" };
  const numbered = String(line).match(/^\s*0*(\d{1,3})\s*[.)-](?:\s+|$)(.*)$/u);
  if (numbered) {
    return {
      number: Number(numbered[1]),
      rest: numbered[2] || "",
      kind: questionFormat === "true_false" ? "true_false" : "multiple_choice",
      style: questionFormat === "true_false" ? "numbered_item" : "multiple_choice"
    };
  }
  if (questionFormat === "true_false") {
    const bareItem = String(line).match(/^\s*0*(\d{1,3})(?:\s+(.*\S))?\s*$/u);
    if (bareItem) return { number: Number(bareItem[1]), rest: bareItem[2] || "", kind: "true_false", style: "numbered_item" };
  } else {
    // FGV e outras bancas imprimem o número isolado em uma linha e iniciam
    // o enunciado somente na linha seguinte. A validação contextual abaixo
    // exige uma sequência real de alternativas A/B/C antes de aceitar o número.
    const bareNumber = String(line).match(/^\s*0*(\d{1,3})\s*$/u);
    if (bareNumber) return {
      number: Number(bareNumber[1]),
      rest: "",
      kind: "multiple_choice",
      style: "bare_multiple_choice"
    };
  }
  return null;
}

export function hasQuestionNumberSequenceGap(questionNumbers = [], previousQuestionNumber = null) {
  const numbers = [...new Set(
    (Array.isArray(questionNumbers) ? questionNumbers : [])
      .map(Number)
      .filter(number => Number.isInteger(number) && number > 0)
  )].sort((left, right) => left - right);
  let previous = Number.isInteger(previousQuestionNumber) && previousQuestionNumber > 0
    ? previousQuestionNumber
    : null;
  for (const number of numbers) {
    if (previous !== null && number > previous + 1) return true;
    if (previous === null || number > previous) previous = number;
  }
  return false;
}

export function hasQuestionStartMarkerInOcrText(text, questionFormat = "multiple_choice") {
  return String(text || "").split(/[\r\n\f]+/u).some(line => {
    if (Number(parseQuestionStart(line, questionFormat)?.number) > 0) return true;

    // Em páginas em duas colunas, o OCR pode colar o título da seção e o
    // número da próxima questão na mesma linha. Reconhece esse marcador
    // somente quando o prefixo é um título plausível e há enunciado após ele.
    const marker = /\s(0*\d{1,3})\s+(\S.*)$/gu;
    let match;
    while ((match = marker.exec(line))) {
      const heading = line.slice(0, match.index).trim();
      if (Number(match[1]) > 0 && match[2].trim().length >= 20
        && isTitleLikeSectionHeading(heading)) return true;
    }
    return false;
  });
}

function isTrueFalseCommandLine(line) {
  return /^\s*(?:a respeito|no que se refere|acerca de|acerca da|acerca do|em relação|em relacao|com relação|com relacao|considerando|julgue|no tocante|quanto a|no âmbito|no ambito|a propósito|a proposito|relativamente|com base|de acordo com|à luz|a luz|diante de)\b/i.test(String(line || ""));
}


export function splitPdfColumns(pageText, questionFormat = "multiple_choice", { allowBareOptions = true } = {}) {
  const text = String(pageText || "").replace(/\r/g, "");
  const lines = text.split("\n");
  const maxLineLength = Math.max(0, ...lines.map(line => line.length));
  const unchanged = (reason, gapVotes = 0, detail = {}) => ({
    text, split: false, columnSplitReason: reason, columnGapVotes: gapVotes, ...detail
  });
  if (maxLineLength < 90) return unchanged("page_width_too_short");

  // pdftotext -layout aligns the two columns at a stable character position,
  // but the gap may be only one space or may vary by a few columns. Collect
  // the end of each whitespace run and look for a recurring vertical boundary.
  const gaps = [];
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const matcher = /\s+/g;
    let match;
    while ((match = matcher.exec(line))) {
      const end = match.index + match[0].length;
      // A single space is ordinary word separation. Treat only visible
      // multi-space runs as column gutters, otherwise wrapped prose creates
      // false boundaries near the middle of the paragraph.
      if (match[0].length < 2) continue;
      if (end < 24 || end > maxLineLength * 0.78) continue;
      if (!line.slice(end).trim()) continue;
      gaps.push({ lineIndex, start: match.index, end, width: match[0].length });
    }
  }
  if (!gaps.length) return unchanged("no_recurrent_column_gap");

  let best = null;
  for (const candidate of gaps) {
    const supporters = gaps.filter(gap => Math.abs(gap.end - candidate.end) <= 2);
    const lineIds = new Set(supporters.map(gap => gap.lineIndex));
    const profile = {
      votes: lineIds.size,
      boundary: Math.round(supporters.reduce((sum, gap) => sum + gap.end, 0) / supporters.length),
      averageGapWidth: supporters.reduce((sum, gap) => sum + gap.width, 0) / supporters.length,
      supporters
    };
    const score = profile.votes * 100 + Math.min(profile.averageGapWidth, 12);
    if (!best || score > best.score) best = { ...profile, score };
  }
  if (!best || best.votes < 3) return unchanged("insufficient_column_gap_votes", best?.votes || 0);

  const left = [];
  const right = [];
  let splitRows = 0;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex];
    const nearby = gaps
      // The PDF text layer shifts the right-column gutter by up to several
      // characters on rows where the left column contains only a short marker
      // (for example, "26"). Anchor the split to the dominant gutter but allow
      // this small per-row drift; requiring a supporter row here interleaves
      // the right-column prose into the left question.
      .filter(gap => gap.lineIndex === lineIndex && Math.abs(gap.end - best.boundary) <= 8)
      .sort((a, b) => Math.abs(a.end - best.boundary) - Math.abs(b.end - best.boundary)
        || b.width - a.width)[0];

    if (nearby) {
      const leftText = line.slice(0, nearby.start).trimEnd();
      const rightText = line.slice(nearby.end).trim();
      left.push(leftText);
      right.push(rightText);
      if (leftText && rightText) splitRows += 1;
    } else {
      // pdftotext can indent right-column-only lines a few characters farther
      // right than the dominant gutter. If the first visible glyph is already
      // beyond the detected boundary, keep the whole line in the right column
      // instead of contaminating the left question's prompt/options.
      const firstContent = line.search(/\S/);
      if (firstContent >= 0 && firstContent >= best.boundary - 2) {
        left.push("");
        right.push(line.slice(firstContent).trim());
      } else {
        left.push(line.trimEnd());
        right.push("");
      }
    }
  }

  const leftHasItems = left.some(line => parseQuestionStart(line, questionFormat));
  const rightHasItems = right.some(line => parseQuestionStart(line, questionFormat));
  const countOptions = column => column.filter(line =>
    parseOption(line) || (allowBareOptions && parseBareOption(line))
  ).length;
  const leftOptionCount = countOptions(left);
  const rightOptionCount = countOptions(right);
  const leftHasContent = left.some(line => line.trim());
  const rightHasContent = right.some(line => line.trim());
  const bothColumnsHaveQuestions = leftHasItems && rightHasItems;
  const oneQuestionColumnWithPassage = leftHasItems !== rightHasItems
    && (leftHasItems
      ? leftOptionCount >= 2 && rightOptionCount === 0
      : rightOptionCount >= 2 && leftOptionCount === 0);
  if (!leftHasContent || !rightHasContent
    || (!bothColumnsHaveQuestions && !oneQuestionColumnWithPassage)
    // When questions and their passage occupy separate vertical blocks, the
    // two columns have no same-row overlap. One-sided question evidence plus
    // a stable gutter and at least two options is sufficient to split safely.
    || (bothColumnsHaveQuestions && splitRows < 2)) {
    return unchanged("column_evidence_not_strong_enough", best.votes, {
      columnBoundary: best.boundary, columnSplitRows: splitRows,
      leftHasItems, rightHasItems, leftHasContent, rightHasContent,
      leftOptionCount, rightOptionCount
    });
  }

  return {
    text: left.join("\n") + "\n\n" + right.join("\n"),
    split: true,
    columnBoundary: best.boundary,
    columnGapVotes: best.votes,
    columnSplitRows: splitRows,
    leftHasItems,
    rightHasItems
  };
}


export function stripKnownExamPageArtifacts(value) {
  let text = String(value ?? "").normalize("NFC").replace(/\uF020/g, "");
  const footerPatterns = [
    /\s+POL[IÍ]CIA CIVIL DO PARAN[ÁA]\s+FGV\s+CONHECIMENTO[\s\S]*$/iu,
    /\s+DATAPREV\s*[-–]\s*EMPRESA DE TECNOLOGIA E INFORMAÇÕES DA PREVIDÊNCIA\s+FGV\s+CONHECIMENTO[\s\S]*$/iu,
    /\s+TRIBUNAL DE CONTAS DO ESTADO DE PERNAMBUCO\s+FGV\s+CONHECIMENTO[\s\S]*$/iu,
    /\s+Concurso Público Nacional Unificado\s*[-–]\s*2ª Edição\s+FGV\s+Conhecimento[\s\S]*$/iu,
    /\s+Analista de Controle Externo\s*[–-]\s*Contas Públicas\s*[–-]\s*MANHÃ\s+TIPO\s+BRANCA\s*[–-]\s*PÁGINA\s+\d+[\s\S]*$/iu,
    /\s+Analista de Tecnologia da Informação\s+Administração e Governança\s*[–-]\s*TARDE\s+TIPO\s+1\s*[–—-]\s*P[ÁA]GINA\s+\d+[\s\S]*$/iu,
    /\s+Bloco Temático 1\s+Página\s+\d+[\s\S]*$/iu
  ];
  for (const pattern of footerPatterns) text = text.replace(pattern, "");
  return text.trim();
}

function parseOption(line) {
  const match = String(line).match(/^\s*(?:\(([A-F])\)|\[([A-F])\]|([A-F])[\).:-])\s*(.*?)\s*$/iu);
  if (!match) return null;
  return { id: String(match[1] || match[2] || match[3]).toLowerCase(), text: String(match[4] || "").trim() };
}

function isTitleLikeSectionHeading(value) {
  const heading = String(value || "").trim().replace(/\s+/g, " ");
  if (heading.length < 3 || heading.length > 100 || /[.!?;:]$/u.test(heading)) return false;
  if (/^(?:\(?[A-F]\)|[A-F][).:-])\s/iu.test(heading) || /^\d{1,3}[.)-]?\s/u.test(heading)) return false;
  const words = heading.split(/\s+/u);
  if (words.length < 2 || words.length > 12 || !/^[A-ZÀ-Ý0-9]/u.test(heading)) return false;
  const titleLike = words.filter(word =>
    /^[A-ZÀ-Ý0-9]/u.test(word)
    || /^(?:de|da|do|das|dos|e|em|no|na|nos|nas|para|por|com)$/iu.test(word)
  ).length;
  return titleLike >= Math.ceil(words.length * 0.6);
}

function isStandaloneSectionHeadingBeforeNextQuestion(lines, index, questionFormat = "multiple_choice", maxQuestionNumber = null) {
  if (!isTitleLikeSectionHeading(lines[index])) return false;

  // A section label is only discarded after at least four alternatives have been
  // read and when a real numbered question follows shortly. This avoids
  // deleting ordinary prose that happens to look like a title.
  for (let next = index + 1; next < Math.min(lines.length, index + 6); next += 1) {
    const candidate = String(lines[next] || "").trim();
    if (!candidate) continue;
    const start = parseQuestionStart(candidate, questionFormat);
    if (start?.number > 0 && Number.isInteger(Number(maxQuestionNumber)) && Number(maxQuestionNumber) > 0
      && Number(start.number) > Number(maxQuestionNumber)) continue;
    if (start?.number > 0) {
      if (start.style === "bare_multiple_choice"
        && !hasQuestionOptionSequenceAfterNumber(lines, next, {
          questionFormat,
          allowNumberedMultipleChoice: true,
          allowBareOptions: true,
          currentQuestionNumber: start.number,
          maxQuestionNumber
        })) return false;
      return true;
    }
    if (candidate.length > 100 || parseOption(candidate)) return false;
  }
  return false;
}

function parseQuestionStartAfterSectionHeading(lines, index, questionFormat, currentQuestionNumber, maxQuestionNumber = null) {
  const line = String(lines[index] || "").trim().replace(/\s+/g, " ");
  const marker = /\s+(0*\d{1,3})\s+(\S.*)$/gu;
  let match;
  while ((match = marker.exec(line))) {
    const heading = line.slice(0, match.index).trim();
    const number = Number(match[1]);
    if (number <= Number(currentQuestionNumber)
      || (Number.isInteger(Number(maxQuestionNumber)) && Number(maxQuestionNumber) > 0 && number > Number(maxQuestionNumber))
      || !isTitleLikeSectionHeading(heading)) continue;

    // A page section heading and the next FGV question marker can be merged
    // into one OCR line. Reconstruct only the numeric boundary after a
    // title-like prefix and require a real A/B option sequence below it.
    const candidate = parseQuestionStart(match[1] + ". " + match[2], questionFormat);
    if (!candidate || candidate.number !== number || candidate.rest.trim().length < 20) continue;
    if (!hasQuestionOptionSequenceAfterNumber(lines, index, {
      questionFormat,
      allowNumberedMultipleChoice: true,
      allowBareOptions: true,
      currentQuestionNumber: number,
      maxQuestionNumber
    })) continue;
    return { ...candidate, style: "bare_multiple_choice" };
  }
  return null;
}
function parseBareOption(line) {
  const match = String(line).match(/^\s*([A-F])\s+(\S.*)$/u);
  if (!match || !/^[“"'‘«A-ZÁÉÍÓÚÂÊÔÃÕÇ0-9]/u.test(match[2])) return null;
  return { id: match[1].toLowerCase(), text: match[2].trim() };
}

function hasFollowingBareOptionSequence(lines, startIndex, {
  questionFormat = "multiple_choice",
  allowNumberedMultipleChoice = true,
  allowBareOptions = true,
  maxQuestionNumber = null
} = {}) {
  let expected = "b";
  let matched = 0;
  const end = Math.min(lines.length, startIndex + MAX_BARE_QUESTION_LOOKAHEAD_LINES + 1);
  for (let index = startIndex + 1; index < end; index += 1) {
    const nextStart = parseQuestionStart(lines[index], questionFormat);
    if (nextStart && Number.isInteger(Number(maxQuestionNumber)) && Number(maxQuestionNumber) > 0
      && Number(nextStart.number) > Number(maxQuestionNumber)) continue;
    if (nextStart && (allowNumberedMultipleChoice || nextStart.style !== "multiple_choice")) break;
    const option = parseOption(lines[index]) || (allowBareOptions ? parseBareOption(lines[index]) : null);
    if (!option || option.id !== expected) continue;
    matched += 1;
    expected = String.fromCharCode(expected.charCodeAt(0) + 1);
    if (matched >= 2) return true;
  }
  return false;
}

function hasQuestionOptionSequenceAfterNumber(lines, startIndex, options = {}) {
  const end = Math.min(lines.length, startIndex + MAX_BARE_QUESTION_LOOKAHEAD_LINES + 1);
  for (let index = startIndex + 1; index < end; index += 1) {
    const nextStart = parseQuestionStart(lines[index], options.questionFormat || "multiple_choice");
    if (nextStart && Number.isInteger(Number(options.maxQuestionNumber)) && Number(options.maxQuestionNumber) > 0
      && Number(nextStart.number) > Number(options.maxQuestionNumber)) continue;
    if (nextStart && (options.allowNumberedMultipleChoice !== false || nextStart.style !== "multiple_choice")) {
      // Exam booklets often contain enumerated statements inside a prompt
      // (for example 1., 2), 3.). For a bare FGV question marker, small
      // numbered items are prompt content, not a new question. A genuine
      // subsequent FGV question is represented by a bare marker and remains
      // a hard boundary; numbered question markers above the current item
      // also remain boundaries.
      const isPromptEnumeration = nextStart.style === "multiple_choice"
        && Number(nextStart.number) <= 10
        && Number(options.currentQuestionNumber) > Number(nextStart.number);
      if (!isPromptEnumeration) break;
    }
    const option = parseOption(lines[index]) || (options.allowBareOptions !== false ? parseBareOption(lines[index]) : null);
    if (option?.id === "a" && hasFollowingBareOptionSequence(lines, index, options)) return true;
  }
  return false;
}

export function parseExamPages(pages, documentSha256, {
  questionFormat = "multiple_choice",
  allowNumberedMultipleChoice = true,
  allowBareOptions = true,
  diagnostics = null,
  preserveRejectedCandidates = false,
  maxQuestionNumber = null
} = {}) {
  const parsed = [];
  const boundedMaximumQuestionNumber = Number.isInteger(Number(maxQuestionNumber)) && Number(maxQuestionNumber) > 0
    ? Number(maxQuestionNumber)
    : null;
  const seenFingerprints = new Set();
  const seenQuestionNumbers = new Set();
  let current = null;
  let activeCommandLines = [];

  const addDiagnostic = entry => {
    if (Array.isArray(diagnostics)) diagnostics.push(entry);
  };

  const flush = () => {
    if (!current) return;
    const prompt = formatChemicalFormulaText(stripKnownExamPageArtifacts(current.promptLines.join(" ").replace(/\s+/g, " ").trim()));
    let options = current.options
      .map(item => ({ id: item.id, text: formatChemicalFormulaText(stripKnownExamPageArtifacts(item.text.replace(/\s+/g, " ").trim())) }))
      .filter(item => item.text.length >= 2);
    if (!options.length && questionFormat === "true_false" && current.kind === "true_false") {
      options = [{ id: "c", text: "Certo" }, { id: "e", text: "Errado" }];
    }

    const issues = [];
    const rejectionReasons = [];
    if (current.inlineBoundaryRecovered) {
      issues.push("Limite entre questões recuperado dentro de uma linha OCR; conferir a divisão e o rodapé no PDF.");
      rejectionReasons.push("inline_question_boundary_recovered");
    }
    if (/proposi[cç][õo]es|proposicional|l[oó]gica/i.test(prompt)
      && /(?:\bp\s*[VA]\s*q\b|\bq\s*[VA]\s*r\b|-=\s*r)/i.test([prompt, ...options.map(item => item.text)].join(" "))) {
      issues.push("Possível corrupção OCR de conectivos ou símbolos lógicos; conferir glifos no PDF.");
      rejectionReasons.push("possible_logical_symbol_corruption");
    }
    const spacingSegments = [prompt, ...options.map(item => item.text)];
    const spacingText = spacingSegments.join(" ");
    // Avalia cada enunciado/alternativa isoladamente: texto correto nas opções
    // não pode diluir e esconder espaços ausentes no enunciado.
    const spacingMetrics = measureTextSpacing(prompt);
    const spacingQuality = Math.min(...spacingSegments.map(scoreTextSpacingQuality));
    const spacingSegmentDiagnostics = spacingSegments.map((segment, index) => {
      const metrics = measureTextSpacing(segment);
      return {
        segment: index === 0 ? "prompt" : "option_" + options[index - 1]?.id,
        suspicious: hasSuspiciousWordSpacing(segment, { englishContext: Boolean(current.englishContext) }),
        joinedWordExamples: metrics.joinedWordExamples,
        averageWordLength: Number(metrics.averageWordLength.toFixed(2)),
        spaceRatio: Number(metrics.spaceRatio.toFixed(3))
      };
    }).filter(segment => segment.suspicious);
    const suspiciousWordSpacing = spacingSegmentDiagnostics.length > 0;
    if (suspiciousWordSpacing) {
      issues.push("Espaçamento entre palavras suspeito; OCR ou revisão visual necessária.");
      rejectionReasons.push("suspicious_word_spacing");
    }
    if (prompt.length < 20) {
      issues.push("Enunciado curto ou não identificado com segurança.");
      rejectionReasons.push("prompt_too_short");
    }
    if (prompt.length > 5000) {
      issues.push("Enunciado excede 5.000 caracteres.");
      rejectionReasons.push("prompt_too_long");
    }
    if (options.length < 2 || options.length > 6) {
      issues.push("Quantidade de alternativas fora do intervalo de 2 a 6.");
      rejectionReasons.push("option_count_out_of_range");
    }
    const uniqueOptionIds = new Set(options.map(item => item.id));
    if (uniqueOptionIds.size !== options.length) {
      issues.push("Identificadores de alternativas repetidos.");
      rejectionReasons.push("duplicate_option_ids");
    }

    const optionIds = options.map(item => item.id);
    const validMultipleChoiceIds = optionIds.every((id, index) => id === String.fromCharCode(97 + index));
    const validTrueFalseIds = current.kind === "true_false"
      && questionFormat === "true_false"
      && optionIds.join(",") === "c,e";
    if (!validMultipleChoiceIds && !validTrueFalseIds) {
      issues.push("Identificadores de alternativas não correspondem ao formato declarado.");
      rejectionReasons.push("invalid_option_sequence");
    }

    const hasVisualDependency = /(figura|imagem|gráfico|grafico|tabela|mapa|charge|tirinha|cartaz|cartum|fotografia|ilustra[cç][aã]o)/i.test(prompt);
    if (hasVisualDependency) {
      issues.push("Possível dependência de imagem, tabela, mapa ou texto externo; conferir o PDF visualmente.");
    }

    const structurallyEligible = prompt.length >= 20 && prompt.length <= 5000
      && options.length >= 2 && options.length <= 6
      && uniqueOptionIds.size === options.length
      && (validMultipleChoiceIds || validTrueFalseIds)
      && !suspiciousWordSpacing
      && !current.inlineBoundaryRecovered
      && !rejectionReasons.includes("possible_logical_symbol_corruption");

    const canAttemptSpacingRepair = suspiciousWordSpacing
      && prompt.length >= 20 && prompt.length <= 5000
      && options.length >= 2 && options.length <= 6
      && (validMultipleChoiceIds || validTrueFalseIds)
      && uniqueOptionIds.size === options.length;
    const entry = {
      page: Number(current.page),
      questionNumber: Number(current.number),
      startStyle: current.startStyle,
      promptLength: prompt.length,
      optionCount: options.length,
      optionIds,
      spacingQuality,
      spacingMetrics,
      spacingSegmentDiagnostics,
      hasVisualDependency,
      ocrUsed: Boolean(current.ocrUsed),
      accepted: false,
      rejectionReasons,
      ...(canAttemptSpacingRepair ? {
        repairCandidate: {
          prompt,
          options: options.map(item => ({ id: item.id, text: item.text }))
        }
      } : {})
    };

    const canonical = normalizeQuestionText(prompt + " " + options.map(item => item.id + " " + item.text).join(" "));
    const fingerprint = sha256(canonical);
    const sourceItemKey = current.page + ":" + current.number;
    const duplicateReasons = [];
    if (seenFingerprints.has(fingerprint)) duplicateReasons.push("duplicate_fingerprint");
    if (seenQuestionNumbers.has(sourceItemKey)) duplicateReasons.push("duplicate_source_page_number");
    for (const reason of duplicateReasons) {
      if (!entry.rejectionReasons.includes(reason)) entry.rejectionReasons.push(reason);
    }
    const duplicateCandidate = duplicateReasons.length > 0;
    if (structurallyEligible && !duplicateCandidate) {
      parsed.push({
        source_page: current.page,
        source_question_number: current.number,
        prompt,
        options,
        suggested_answer: null,
        fingerprint,
        extraction_status: current.ocrFailed ? "needs_review" : "extracted",
        extraction_flags: [
          ...rejectionReasons,
          ...(current.ocrFailed ? ["low_ocr_confidence"] : [])
        ],
        ocr_used: Boolean(current.ocrUsed),
        ocr_confidence: Number(current.ocrConfidence) || 0,
        ocr_word_count: Number(current.ocrWordCount) || 0,
        ocr_pages: [...new Set(current.ocrPages || [Number(current.page)])],
        ocr_failed: Boolean(current.ocrFailed),
        review_notes: (issues.join(" ") || "Extração automática estruturada; gabarito deve corresponder à publicação definitiva.")
          + (current.ocrRecovered ? " Estrutura recuperada por OCR de colunas recortadas; conferir enunciado e alternativas com o PDF oficial." : "")
      });
      seenFingerprints.add(fingerprint);
      seenQuestionNumbers.add(sourceItemKey);
      entry.accepted = true;
    } else if (preserveRejectedCandidates) {
      // A validação estrutural classifica o candidato, mas não apaga o conteúdo
      // reconhecido. Mesmo sem texto reconhecido, o marcador e a página ficam
      // preservados como pendência explícita de extração.
      parsed.push({
        source_page: current.page,
        source_question_number: current.number,
        prompt,
        options,
        suggested_answer: null,
        fingerprint,
        extraction_status: "needs_review",
        extraction_flags: [
          ...rejectionReasons,
          ...(prompt || options.length ? [] : ["no_recognized_content"]),
          ...(current.ocrFailed ? ["low_ocr_confidence"] : []),
          ...(current.ocrRecovered ? ["column_ocr_recovery"] : [])
        ],
        ocr_used: Boolean(current.ocrUsed),
        ocr_confidence: Number(current.ocrConfidence) || 0,
        ocr_word_count: Number(current.ocrWordCount) || 0,
        ocr_pages: [...new Set(current.ocrPages || [Number(current.page)])],
        ocr_failed: Boolean(current.ocrFailed),
        review_notes: "Candidato preservado sem aprovação estrutural. " + issues.join(" ")
          + (current.ocrRecovered ? " OCR de colunas recortadas; conferir integralmente com o PDF oficial." : "")
      });
    }
    addDiagnostic(entry);
    current = null;
  };

  for (const page of pages) {
    const pageNumber = Number(page.page);
    if (current && page.ocrUsed) {
      current.ocrUsed = true;
      const pageConfidence = Number(page.ocrConfidence) || 0;
      current.ocrConfidence = current.ocrConfidence === null || current.ocrConfidence === undefined
        ? pageConfidence
        : Math.min(Number(current.ocrConfidence), pageConfidence);
      current.ocrWordCount = (Number(current.ocrWordCount) || 0) + (Number(page.ocrWordCount) || 0);
      current.ocrFailed = Boolean(current.ocrFailed || page.ocrFailed || pageConfidence < 92);
      current.ocrPages = [...new Set([...(current.ocrPages || []), pageNumber])];
    }
    const lines = String(page.text || "").replace(/\r/g, "").split("\n");
    let discursiveSectionStarted = false;
    for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
      const line = lines[lineIndex];
      if (!discursiveSectionStarted && questionFormat === "multiple_choice"
        && /^\s*(?:(?:QUEST(?:Ã|A)O|PROVA)\s+)?DISCURSIVA\b/iu.test(line)) {
        // FGV discursiva sections use (a), (b), ... subitems. They are not
        // objective alternatives and must not become duplicate question rows.
        flush();
        activeCommandLines = [];
        discursiveSectionStarted = true;
        continue;
      }
      if (discursiveSectionStarted) continue;
      if (current && current.options.length >= 4
        && String(current.options.at(-1)?.text || "").trim().length >= 4
        && isStandaloneSectionHeadingBeforeNextQuestion(lines, lineIndex, questionFormat, boundedMaximumQuestionNumber)) {
        continue;
      }
      let start = current && current.options.length >= 4
        && String(current.options.at(-1)?.text || "").trim().length >= 4
        ? parseQuestionStartAfterSectionHeading(lines, lineIndex, questionFormat, current.number, boundedMaximumQuestionNumber)
        : null;
      if (!start) start = parseQuestionStart(line, questionFormat);

      // The matched official answer-key section defines the maximum valid
      // question number. Larger OCR markers may be numbers inside posters,
      // tables, contact details, or other visual source material.
      if (start && boundedMaximumQuestionNumber && Number(start.number) > boundedMaximumQuestionNumber) {
        addDiagnostic({
          page: pageNumber,
          questionNumber: Number(start.number),
          startStyle: start.style || "multiple_choice",
          accepted: false,
          rejectionReasons: ["question_number_exceeds_official_key_range"]
        });
        start = null;
      }

      if (start?.style === "multiple_choice" && !allowNumberedMultipleChoice) {
        addDiagnostic({
          page: pageNumber,
          questionNumber: Number(start.number),
          startStyle: start.style,
          accepted: false,
          rejectionReasons: ["numbered_marker_not_allowed_for_board"]
        });
        start = null;
      } else if (start?.style === "multiple_choice" && current && current.options.length === 0) {
        // FGV may use "21. texto" inside a prompt. Before any alternatives
        // have begun, treat dotted numeric lines as prompt continuation rather
        // than a new question. Real numbered questions resume after options.
        start = null;
      }

      if (start?.style === "bare_multiple_choice"
        && !hasQuestionOptionSequenceAfterNumber(lines, lineIndex, {
          questionFormat, allowNumberedMultipleChoice, allowBareOptions,
          currentQuestionNumber: start.number,
          maxQuestionNumber: boundedMaximumQuestionNumber
        })) {
        addDiagnostic({
          page: pageNumber,
          questionNumber: Number(start.number),
          startStyle: start.style,
          accepted: false,
          rejectionReasons: ["no_following_option_sequence"]
        });
        start = null;
      }

      if (start && start.number > 0) {
        flush();
        current = {
          number: start.number,
          kind: start.kind,
          startStyle: start.style || "multiple_choice",
          page: pageNumber,
          ocrUsed: Boolean(page.ocrUsed),
          ocrConfidence: Number(page.ocrConfidence) || 0,
          ocrWordCount: Number(page.ocrWordCount) || 0,
          ocrFailed: Boolean(page.ocrFailed || Number(page.ocrConfidence) < 92),
          ocrRecovered: page.ocrRecovery?.applied === true
            && (page.ocrRecovery.newlyRecoveredQuestionNumbers || []).includes(Number(start.number)),
          ocrPages: [pageNumber],
          englishContext: isLikelyEnglishSpacingText(page.text),
          promptLines: questionFormat === "true_false" && start.style === "numbered_item"
            ? [...activeCommandLines]
            : [],
          options: []
        };
        if (start.style === "item_marker") activeCommandLines = [];
        if (start.rest.trim()) current.promptLines.push(start.rest.trim());
        continue;
      }

      if (questionFormat === "true_false"
        && current?.startStyle !== "item_marker"
        && isTrueFalseCommandLine(line)) {
        if (current && current.promptLines.some(value => value.trim())) flush();
        activeCommandLines = [String(line).trim()];
        continue;
      }

      if (!current) {
        if (questionFormat === "true_false" && isTrueFalseCommandLine(line)) {
          activeCommandLines = [String(line).trim()];
        }
        continue;
      }

      let option = parseOption(line);
      if (option && current.kind !== "true_false" && current.options.length === 4) {
        // OCR can concatenate the end of alternative E, a page footer and
        // the next numbered FGV question into one line. Recover only a
        // strictly sequential marker with a substantial following prompt;
        // preserve both sides as needs_review rather than treating the split
        // as a verified transcription.
        const marker = option.text.match(/(?:^|\s)(0*\d{1,3})\s+(?=[A-ZÀ-Ý])/u);
        const markerIndex = marker ? marker.index + marker[0].lastIndexOf(marker[1]) : -1;
        const nextNumber = marker ? Number(marker[1]) : 0;
        const nextPrompt = markerIndex >= 0 ? option.text.slice(markerIndex + marker[1].length).trim() : "";
        const previousText = markerIndex >= 0 ? option.text.slice(0, markerIndex).trim() : "";
        if (marker && nextNumber === Number(current.number) + 1
          && previousText.length >= 3 && /[.!?)]/u.test(previousText.slice(0, 16))
          && nextPrompt.length >= 20) {
          current.inlineBoundaryRecovered = true;
          option.text = previousText;
          current.options.push(option);
          flush();
          current = {
            number: nextNumber,
            kind: "multiple_choice",
            startStyle: "inline_recovered",
            page: pageNumber,
            ocrUsed: Boolean(page.ocrUsed),
            ocrConfidence: Number(page.ocrConfidence) || 0,
            ocrWordCount: Number(page.ocrWordCount) || 0,
            ocrFailed: Boolean(page.ocrFailed || Number(page.ocrConfidence) < 92),
            ocrRecovered: false,
            ocrPages: [pageNumber],
            englishContext: isLikelyEnglishSpacingText(page.text),
            promptLines: [nextPrompt],
            options: [],
            inlineBoundaryRecovered: true
          };
          continue;
        }
      }
      if (!option && current.kind !== "true_false") {
        const bareOption = allowBareOptions ? parseBareOption(line) : null;
        const expectedId = String.fromCharCode(97 + current.options.length);
        const firstBareSequence = current.options.length === 0
          && bareOption?.id === "a"
          && hasFollowingBareOptionSequence(lines, lineIndex, {
            questionFormat, allowNumberedMultipleChoice, allowBareOptions,
            maxQuestionNumber: boundedMaximumQuestionNumber
          });
        const nextBareOption = current.options.length > 0 && bareOption?.id === expectedId;
        if (firstBareSequence || nextBareOption) option = bareOption;
      }

      if (option) {
        current.options.push(option);
      } else if (current.options.length) {
        if (line.trim()) current.options[current.options.length - 1].text += " " + line.trim();
      } else if (line.trim() && !(current.kind === "true_false" && /^\s*GABARITO\s*:/i.test(line))) {
        current.promptLines.push(line.trim());
      }
    }
  }
  flush();
  return parsed;
}

function validateMetadata(metadata) {
  const required = ["board", "exam_name", "exam_year", "discipline", "source_url", "exam_pdf_url"];
  for (const field of required) {
    if (metadata?.[field] === undefined || String(metadata[field]).trim() === "") {
      throw new Error("Metadado obrigatório ausente: " + field);
    }
  }
  const year = Number(metadata.exam_year);
  if (!Number.isInteger(year) || year < 1900 || year > 2200) {
    throw new Error("Ano da prova inválido.");
  }
  for (const field of ["source_url", "exam_pdf_url", "source_terms_url"]) {
    if (!metadata[field]) continue;
    let url;
    try { url = new URL(metadata[field]); } catch { throw new Error("URL inválida em " + field + "."); }
    if (url.protocol !== "https:" || url.username || url.password) {
      throw new Error(field + " deve ser uma URL HTTPS sem credenciais.");
    }
    if ((field === "source_url" || field === "exam_pdf_url") && !isTrustedOfficialUrl(url.href)) {
      throw new Error(field + " precisa pertencer ao domínio oficial da banca/órgão ou a um provedor oficial autorizado.");
    }
  }
  const rightsBasis = String(metadata.rights_basis || "official_publication");
  if (!RIGHTS_BASES.has(rightsBasis)) throw new Error("Fundamento de reutilização não reconhecido.");
  const questionFormat = String(metadata.question_format || "multiple_choice");
  if (!["multiple_choice", "true_false"].includes(questionFormat)) {
    throw new Error("Formato de questão não reconhecido; use multiple_choice ou true_false.");
  }
  if (rightsBasis === "official_publication" && metadata.official_release_verified !== true) {
    throw new Error("Confirme official_release_verified=true somente após verificar a publicação no domínio oficial da banca/órgão.");
  }
  return { ...metadata, exam_year: year, rights_basis: rightsBasis, question_format: questionFormat };
}

export function buildImportManifest(metadata, documentSha256, questions, warnings = []) {
  if (!/^[0-9a-f]{64}$/.test(String(documentSha256 || ""))) {
    throw new Error("Hash SHA-256 do documento inválido.");
  }
  const verifiedMetadata = validateMetadata(metadata);
  return {
    format: "editalradar-exam-import-v1",
    generated_at: new Date().toISOString(),
    metadata: {
      board: String(verifiedMetadata.board).trim(),
      exam_name: String(verifiedMetadata.exam_name).trim(),
      exam_year: verifiedMetadata.exam_year,
      discipline: String(verifiedMetadata.discipline).trim(),
      topic: String(verifiedMetadata.topic || "A classificar").trim(),
      question_format: verifiedMetadata.question_format,
      role_name: String(verifiedMetadata.role_name || "").trim(),
      source_url: verifiedMetadata.source_url,
      exam_pdf_url: verifiedMetadata.exam_pdf_url,
      rights_basis: verifiedMetadata.rights_basis,
      rights_holder: verifiedMetadata.rights_holder || null,
      license_proof_url: verifiedMetadata.license_proof_url || null,
      source_terms_url: verifiedMetadata.source_terms_url || null,
      source_restrictions: verifiedMetadata.source_restrictions || "",
      source_license: verifiedMetadata.source_license || null,
      source_attribution: verifiedMetadata.source_attribution || null,
      official_release_verified: verifiedMetadata.official_release_verified === true
    },
    source_document_sha256: documentSha256,
    rights_review_status: "not_reviewed",
    publication_status: "pending_admin_review",
    warnings,
    imports: questions.map((question) => ({
      ...question,
      source_document_sha256: documentSha256,
      board: String(verifiedMetadata.board).trim(),
      exam_name: String(verifiedMetadata.exam_name).trim(),
      exam_year: verifiedMetadata.exam_year,
      discipline: String(verifiedMetadata.discipline).trim(),
      topic: String(verifiedMetadata.topic || "A classificar").trim(),
      question_format: verifiedMetadata.question_format,
      role_name: String(verifiedMetadata.role_name || "").trim(),
      source_url: verifiedMetadata.source_url,
      exam_pdf_url: verifiedMetadata.exam_pdf_url,
      rights_basis: verifiedMetadata.rights_basis,
      rights_review_status: "not_reviewed",
      status: "pending"
    }))
  };
}

function command(commandName, args, options = {}) {
  return execFileSync(commandName, args, {
    encoding: options.encoding || "utf8",
    maxBuffer: 16 * 1024 * 1024,
    timeout: options.timeout || 20000,
    stdio: ["ignore", "pipe", "pipe"]
  });
}

export function scoreQuestionExtraction(questions = []) {
  const numbers = (Array.isArray(questions) ? questions : [])
    .map(question => Number(question?.source_question_number))
    .filter(number => Number.isInteger(number) && number >= 1 && number <= 300);
  const uniqueNumbers = new Set(numbers);
  const duplicateCount = numbers.length - uniqueNumbers.size;
  // A new, distinct item is more informative than repeating an already-seen number.
  return uniqueNumbers.size * 1000 - duplicateCount * 100 + numbers.length;
}

export function ocrPreservesQuestionStructure(
  originalPage,
  ocrText,
  questionFormat = "multiple_choice",
  { allowNumberedMultipleChoice = true, allowBareOptions = true, maxQuestionNumber = null } = {}
) {
  const collect = text => {
    const diagnostics = [];
    const parsed = parseExamPages(
      [{ page: Number(originalPage.page), text: String(text || "") }],
      "0".repeat(64),
      { questionFormat, allowNumberedMultipleChoice, allowBareOptions, maxQuestionNumber, diagnostics }
    );
    const counts = new Map();
    for (const item of diagnostics) {
      if (!Number.isInteger(Number(item.questionNumber))) continue;
      const key = Number(item.questionNumber);
      const count = Number(item.optionCount) || 0;
      counts.set(key, Math.max(counts.get(key) || 0, count));
    }
    for (const item of parsed) {
      const key = Number(item.source_question_number);
      counts.set(key, Math.max(counts.get(key) || 0, item.options?.length || 0));
    }
    return counts;
  };

  const original = collect(originalPage.text);
  const candidate = collect(ocrText);
  return [...original.entries()].every(([number, optionCount]) =>
    candidate.has(number) && candidate.get(number) >= optionCount
  );
}

const STRUCTURAL_RECOVERY_REASONS = new Set([
  "no_following_option_sequence",
  "option_count_out_of_range",
  "duplicate_option_ids",
  "invalid_option_sequence"
]);
const MAX_COLUMN_RECOVERY_PAGES = 8;
const MAX_SEQUENCE_GAP_RECOVERY_PAGES = 4;
// Preserve the column's own question header; cropping below it makes the
// next column's A–E alternatives look like extra options for the previous question.
const COLUMN_RECOVERY_TOP_RATIO = 0;
const COLUMN_RECOVERY_BOTTOM_RATIO = 0.93;

function parsePageForRecovery(text, parseOptions = {}) {
  const diagnostics = [];
  const questions = parseExamPages(
    [{ page: 1, text: String(text || "") }],
    "0".repeat(64),
    { ...parseOptions, diagnostics }
  );
  return { questions, diagnostics };
}

/**
 * A page needs column recovery only when the parser rejected a question for a
 * structural reason (option sequence/count/duplication). Spacing-only rejections
 * are not recoverable by re-reading the layout and stay quarantined.
 */
export function pageNeedsStructuralRecovery(text, parseOptions = {}) {
  const { diagnostics } = parsePageForRecovery(text, parseOptions);
  return diagnostics.some(entry => entry.accepted !== true
    && Array.isArray(entry.rejectionReasons)
    && entry.rejectionReasons.some(reason => STRUCTURAL_RECOVERY_REASONS.has(reason)));
}

/**
 * Decides whether a recovered page reading may replace the original one.
 * It must recover strictly more questions and must not change the exact text of
 * any question the original reading already accepted (no silent rewrites).
 */
export function reconcileColumnRecovery(originalText, recoveredText, parseOptions = {}) {
  const original = parsePageForRecovery(originalText, parseOptions);
  const recovered = parsePageForRecovery(recoveredText, parseOptions);
  const numbersOf = questions => questions.map(question => Number(question.source_question_number));
  const base = {
    originalQuestionNumbers: numbersOf(original.questions),
    recoveredQuestionNumbers: numbersOf(recovered.questions)
  };
  if (recovered.questions.length <= original.questions.length) {
    return { ...base, applied: false, reason: "no_additional_questions_recovered" };
  }
  const signature = question => JSON.stringify([question.prompt, question.options.map(option => [option.id, option.text])]);
  const recoveredByNumber = new Map(recovered.questions.map(question => [Number(question.source_question_number), question]));
  for (const question of original.questions) {
    const match = recoveredByNumber.get(Number(question.source_question_number));
    if (!match || signature(match) !== signature(question)) {
      return { ...base, applied: false, reason: "recovery_would_change_accepted_question_" + question.source_question_number };
    }
  }
  const originalSet = new Set(base.originalQuestionNumbers);
  return {
    ...base,
    applied: true,
    reason: "additional_questions_recovered",
    newlyRecoveredQuestionNumbers: base.recoveredQuestionNumbers.filter(number => !originalSet.has(number))
  };
}

export async function extractPdfPages(pdfPath, questionFormat = "multiple_choice", {
  allowNumberedMultipleChoice = true,
  allowBareOptions = true,
  maxQuestionNumber = null
} = {}) {
  const recoveryParseOptions = { questionFormat, allowNumberedMultipleChoice, allowBareOptions, maxQuestionNumber };
  // O PDF é usado apenas como origem para renderização. Todas as imagens são
  // criadas antes de qualquer OCR; a transcrição vem exclusivamente dessas imagens.
  const info = command("pdfinfo", [pdfPath]);
  const pageCount = Number(info.match(/^Pages:\s+(\d+)/m)?.[1] || 0);
  if (!pageCount || pageCount > MAX_PDF_PAGES) throw new Error("PDF sem paginação identificável ou acima do limite de " + MAX_PDF_PAGES + " páginas.");

  const tempDir = await mkdtemp(path.join(os.tmpdir(), "editalradar-image-ocr-"));
  const pages = [];
  const warnings = [];
  const renderedImages = [];
  const extractionSelection = { mode: "rendered_page_image_ocr", source: "rendered_page_images_only", nativePdfTextUsed: false, renderedDpi: 240, ocrPasses: [3, 6, 11], layoutScore: null, layoutTextQuality: null, rawScore: null, rawTextQuality: null };
  try {
    // Fase 1: renderizar e validar a imagem de cada página do documento inteiro.
    for (let pageNumber = 1; pageNumber <= pageCount; pageNumber += 1) {
      const prefix = path.join(tempDir, "page-" + String(pageNumber).padStart(4, "0"));
      const imagePath = prefix + ".png";
      try {
        command("pdftoppm", ["-f", String(pageNumber), "-l", String(pageNumber), "-r", "240", "-singlefile", "-png", pdfPath, prefix], { timeout: 45000 });
        if (!existsSync(imagePath)) throw new Error("Imagem renderizada não encontrada.");
        const { size } = await (await import("node:fs/promises")).stat(imagePath);
        if (size < 100 || size > 20 * 1024 * 1024) throw new Error("Imagem renderizada inválida ou acima de 20 MB.");
        renderedImages.push({ page: pageNumber, imagePath });
      } catch (error) {
        renderedImages.push({ page: pageNumber, imagePath: null, renderError: String(error?.message || error).slice(0, 180) });
      }
    }

    // Fase 2: somente depois de todas as páginas renderizadas, executar OCR nas imagens.
    let columnRecoveryPages = 0;
    let sequenceGapRecoveryPages = 0;
    let lastQuestionNumber = null;
    const recoverPageByColumns = pageNumber => {
      const dpi = 240;
      const info = command("pdfinfo", ["-f", String(pageNumber), "-l", String(pageNumber), pdfPath]);
      const size = info.match(new RegExp("Page\\s+" + pageNumber + "\\s+size:\\s+([0-9.]+)\\s+x\\s+([0-9.]+)\\s+pts"));
      if (!size) return [];
      const width = Math.ceil(Number(size[1]) * dpi / 72);
      const height = Math.ceil(Number(size[2]) * dpi / 72);
      const middle = Math.floor(width / 2);
      const top = Math.floor(height * COLUMN_RECOVERY_TOP_RATIO);
      const cropHeight = Math.floor(height * COLUMN_RECOVERY_BOTTOM_RATIO) - top;
      const columns = [{ x: 0, width: middle }, { x: middle, width: width - middle }];
      const cropImages = columns.map((column, index) => {
        const prefix = path.join(tempDir, "col-" + String(pageNumber).padStart(4, "0") + "-" + index);
        command("pdftoppm", [
          "-f", String(pageNumber), "-l", String(pageNumber), "-r", String(dpi),
          "-x", String(column.x), "-y", String(top), "-W", String(column.width), "-H", String(cropHeight),
          "-singlefile", "-png", pdfPath, prefix
        ], { timeout: 45000 });
        return prefix + ".png";
      });
      const candidates = [];
      for (const psm of [6, 4]) {
        try {
          const removedHeadingLines = [];
          const parts = cropImages.map(image => {
            const filtered = filterOversizedHeadingLines(
              command("tesseract", [image, "stdout", "-l", "por+eng", "--psm", String(psm), "tsv"], { timeout: 45000 })
            );
            removedHeadingLines.push(...filtered.removedLines);
            return parseTesseractTsv(filtered.tsv);
          });
          candidates.push({
            removedHeadingLines,
            text: parts.map(part => part.text).join("\n\n"),
            meanConfidence: Math.min(...parts.map(part => part.meanConfidence)),
            words: parts.reduce((sum, part) => sum + part.words, 0),
            psm
          });
        } catch {
          // Uma passagem de recuperação que falha não invalida as demais evidências.
        }
      }
      return candidates;
    };
    for (const rendered of renderedImages) {
      if (!rendered.imagePath) {
        pages.push({ page: rendered.page, text: "", extractionMode: "rendered_page_image_ocr", ocrUsed: true, ocrConfidence: 0, ocrWordCount: 0, ocrFailed: true, columnsSplit: false });
        warnings.push("Falha ao renderizar a imagem da página " + rendered.page + ": " + rendered.renderError + ". Página bloqueada para revisão.");
        continue;
      }
      try {
        const ocrCandidates = [];
        const ocrTsvCandidates = [];
        let circledOptionMarkers = [];
        let psm6Tsv = null;
        const runOcrPass = (psm) => {
          try {
            const tsv = command("tesseract", [rendered.imagePath, "stdout", "-l", "por+eng", "--psm", String(psm), "tsv"], { timeout: 45000 });
            if (psm === 6) psm6Tsv = tsv;
            ocrTsvCandidates.push({ psm, tsv, source: "original" });
            ocrCandidates.push({ ...parseTesseractTsv(tsv), psm });
            return true;
          } catch {
            // Uma falha isolada de segmentação não invalida as demais evidências.
            return false;
          }
        };
        // Alta confiança só encerra quando também há estrutura reconhecida.
        for (const psm of [3, 6, 11]) {
          runOcrPass(psm);
          const best = selectBestImageOcrPass(ocrCandidates, questionFormat, recoveryParseOptions);
          if (best.meanConfidence >= 96 && best.words >= 20 && best.structuralQuestionCount > 0) break;
        }
        if (questionFormat === "multiple_choice" && !psm6Tsv) runOcrPass(6);
        let circledOptionNormalization = null;
        if (questionFormat === "multiple_choice" && psm6Tsv) {
          const markerTsvPath = path.join(tempDir, "page-" + String(rendered.page).padStart(4, "0") + "-markers.tsv");
          const normalizedMarkerImage = path.join(tempDir, "page-" + String(rendered.page).padStart(4, "0") + "-markers.png");
          try {
            await writeFile(markerTsvPath, psm6Tsv, { encoding: "utf8", mode: 0o600 });
            const normalizerPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "preprocess_circled_option_markers.py");
            const normalization = JSON.parse(command("python3", [
              normalizerPath, "--image", rendered.imagePath, "--tsv", markerTsvPath, "--output", normalizedMarkerImage
            ], { timeout: 45000 }));
            circledOptionMarkers = Array.isArray(normalization.markers) ? normalization.markers : [];
            circledOptionNormalization = {
              attempted: true,
              applied: normalization.applied === true,
              markerCount: Number(normalization.markerCount) || 0,
              recognizedMarkerCount: Number(normalization.recognizedMarkerCount) || 0,
              laneCount: Number(normalization.laneCount) || 0,
              reason: String(normalization.reason || "").slice(0, 100)
            };
            if (circledOptionNormalization.applied) {
              for (const psm of [6, 4]) {
                try {
                  const normalizedTsv = command("tesseract", [normalizedMarkerImage, "stdout", "-l", "por+eng", "--psm", String(psm), "tsv"], { timeout: 45000 });
                  ocrTsvCandidates.push({ psm, tsv: normalizedTsv, source: "normalized" });
                  ocrCandidates.push({ ...parseTesseractTsv(normalizedTsv), psm, circledOptionNormalization });
                } catch {
                  // OCR normalizado é auxiliar; a imagem original continua disponível.
                }
              }
            }
          } catch (error) {
            circledOptionNormalization = {
              attempted: true,
              applied: false,
              markerCount: 0,
              laneCount: 0,
              reason: "preprocessing_unavailable:" + String(error?.message || error).slice(0, 72)
            };
          }
        }
        let circledOptionGeometricPassCount = 0;
        if (circledOptionNormalization?.applied && circledOptionMarkers.length >= 4) {
          for (const candidate of ocrTsvCandidates) {
            const reconstructed = reconstructTesseractTextWithCircledMarkers(
              candidate.tsv,
              circledOptionMarkers
            );
            if (reconstructed.recognizedMarkerCount < 4 || !reconstructed.text) continue;
            ocrCandidates.push({
              ...parseTesseractTsv(candidate.tsv),
              ...reconstructed,
              psm: candidate.psm,
              circledOptionReconstruction: true,
              circledOptionTsvSource: candidate.source,
              circledOptionNormalization
            });
            circledOptionGeometricPassCount += 1;
          }
        }
        if (circledOptionNormalization) {
          circledOptionNormalization = {
            ...circledOptionNormalization,
            geometricPassCount: circledOptionGeometricPassCount
          };
        }
        let ocr = selectBestImageOcrPass(ocrCandidates, questionFormat, recoveryParseOptions);
        if (circledOptionNormalization && !ocr.circledOptionNormalization) {
          ocr = { ...ocr, circledOptionNormalization };
        }
        // Recuperação adicional quando o OCR geral não encontra questões ou tem baixa confiança.
        if (!ocr.text || !ocr.words || ocr.meanConfidence < 92 || ocr.structuralQuestionCount === 0) {
          for (const psm of [4, 12]) runOcrPass(psm);
          if (circledOptionNormalization?.applied && circledOptionMarkers.length >= 4) {
            const alreadyReconstructedCandidates = new Set(
              ocrCandidates
                .filter(candidate => candidate.circledOptionReconstruction)
                .map(candidate => String(candidate.circledOptionTsvSource || "unknown") + ":" + Number(candidate.psm))
            );
            for (const candidate of ocrTsvCandidates) {
              if (candidate.source !== "original"
                || ![4, 12].includes(Number(candidate.psm))
                || alreadyReconstructedCandidates.has(String(candidate.source) + ":" + Number(candidate.psm))) continue;
              const reconstructed = reconstructTesseractTextWithCircledMarkers(
                candidate.tsv,
                circledOptionMarkers
              );
              if (reconstructed.recognizedMarkerCount < 4 || !reconstructed.text) continue;
              ocrCandidates.push({
                ...parseTesseractTsv(candidate.tsv),
                ...reconstructed,
                psm: candidate.psm,
                circledOptionReconstruction: true,
                circledOptionTsvSource: candidate.source,
                circledOptionNormalization
              });
              circledOptionGeometricPassCount += 1;
              alreadyReconstructedCandidates.add(String(candidate.source) + ":" + Number(candidate.psm));
            }
          }
          if (circledOptionNormalization) {
            circledOptionNormalization = {
              ...circledOptionNormalization,
              geometricPassCount: circledOptionGeometricPassCount
            };
          }
          ocr = selectBestImageOcrPass(ocrCandidates, questionFormat, recoveryParseOptions);
          if (circledOptionNormalization) ocr = { ...ocr, circledOptionNormalization };
        }
        // Recuperação localizada: só para páginas com rejeição estrutural. O OCR
        // original nunca é descartado; ambos ficam registrados como evidência.
        let ocrRecovery = null;
        const hasQuestionStartMarker = hasQuestionStartMarkerInOcrText(ocr.text, questionFormat);
        const currentQuestionNumbers = String(ocr.text || "")
          .split(/[\\r\\n\\f]+/u)
          .map(line => Number(parseQuestionStart(line, questionFormat)?.number))
          .filter(number => Number.isInteger(number) && number > 0);
        const previousQuestionNumber = lastQuestionNumber;
        const questionNumberSequenceGap = hasQuestionNumberSequenceGap(
          currentQuestionNumbers,
          previousQuestionNumber
        );
        if (currentQuestionNumbers.length) {
          lastQuestionNumber = Math.max(lastQuestionNumber || 0, ...currentQuestionNumbers);
        }
        const structuralRecoveryNeeded = Boolean(ocr.text)
          && (pageNeedsStructuralRecovery(ocr.text, recoveryParseOptions)
            || (Number(ocr.structuralQuestionCount) === 0 && Number(ocr.words) >= 100 && hasQuestionStartMarker)
            || questionNumberSequenceGap);
        const sequenceGapRecoveryBudgetAvailable = questionNumberSequenceGap
          && sequenceGapRecoveryPages < MAX_SEQUENCE_GAP_RECOVERY_PAGES;
        if (
          (columnRecoveryPages < MAX_COLUMN_RECOVERY_PAGES || sequenceGapRecoveryBudgetAvailable)
          && structuralRecoveryNeeded
        ) {
          columnRecoveryPages += 1;
          if (sequenceGapRecoveryBudgetAvailable) sequenceGapRecoveryPages += 1;
          try {
            const cropCandidates = recoverPageByColumns(rendered.page);
            const bestCrop = cropCandidates.length ? selectBestImageOcrPass(cropCandidates, questionFormat, recoveryParseOptions) : null;
            if (bestCrop?.text) {
              const reconciliation = reconcileColumnRecovery(ocr.text, bestCrop.text, recoveryParseOptions);
              ocrRecovery = {
                attempted: true,
                method: "column_crop_ocr",
                applied: reconciliation.applied,
                reason: reconciliation.reason,
                originalQuestionNumbers: reconciliation.originalQuestionNumbers,
                recoveredQuestionNumbers: reconciliation.recoveredQuestionNumbers,
                newlyRecoveredQuestionNumbers: reconciliation.newlyRecoveredQuestionNumbers || [],
                originalPsm: ocr.psm,
                recoveredPsm: bestCrop.psm,
                originalConfidence: ocr.meanConfidence,
                recoveredConfidence: bestCrop.meanConfidence,
                originalText: ocr.text,
                recoveredText: bestCrop.text,
                removedHeadingLines: bestCrop.removedHeadingLines || []
              };
              if (reconciliation.applied) {
                ocr = { ...ocr, text: bestCrop.text, meanConfidence: bestCrop.meanConfidence, words: bestCrop.words, psm: bestCrop.psm, layoutSplit: false };
                warnings.push("Página " + rendered.page + ": estrutura recuperada por OCR de colunas recortadas (questões "
                  + ocrRecovery.newlyRecoveredQuestionNumbers.join(", ") + "); OCR original preservado; revisão humana obrigatória.");
              }
            } else {
              ocrRecovery = { attempted: true, method: "column_crop_ocr", applied: false, reason: "no_recovery_candidates" };
            }
          } catch (error) {
            ocrRecovery = { attempted: true, method: "column_crop_ocr", applied: false, reason: "recovery_error", error: String(error?.message || error).slice(0, 180) };
          }
        }
        if (!ocrRecovery && structuralRecoveryNeeded) {
          ocrRecovery = { attempted: false, method: "column_crop_ocr", applied: false, reason: "page_recovery_limit_reached" };
        }
        const failed = !ocr.text || !ocr.words || ocr.meanConfidence < 92;
        pages.push({
          page: rendered.page,
          ...(ocrRecovery ? { ocrRecovery } : {}),
          ...(circledOptionNormalization ? { circledOptionNormalization } : {}),
          ocrRecoveryDecision: {
            hasQuestionStartMarker,
            structuralRecoveryNeeded,
            questionNumberSequenceGap,
            previousQuestionNumber,
            structuralQuestionCount: Number(ocr.structuralQuestionCount) || 0,
            wordCount: Number(ocr.words) || 0,
            markerLines: String(ocr.text || "").split(/[\\r\\n\\f]+/u)
              .map((line, index) => ({ line: index + 1, text: line.trim(), marker: parseQuestionStart(line, questionFormat) }))
              .filter(item => item.marker?.number > 0)
              .slice(0, 12)
          },
          text: ocr.text,
          extractionMode: "rendered_page_image_ocr",
          ocrUsed: true,
          ocrConfidence: ocr.meanConfidence,
          ocrWordCount: ocr.words,
          ocrPsm: ocr.psm,
          ocrStructuralQuestionCount: Number(ocr.structuralQuestionCount) || 0,
          ocrStructuralOptionCount: Number(ocr.structuralOptionCount) || 0,
          ocrLayoutSplit: ocr.layoutSplit === true,
          ocrLayoutBoundary: Number.isFinite(ocr.layoutBoundary) ? ocr.layoutBoundary : null,
          ocrLayoutVotes: Number(ocr.layoutVotes) || 0,
          ocrAttempts: ocrCandidates.length,
          ocrFailed: failed,
          columnsSplit: false
        });
        if (!ocr.text || !ocr.words) warnings.push("OCR não reconheceu texto na imagem da página " + rendered.page + "; revisão visual obrigatória.");
        else if (failed) warnings.push("OCR da imagem da página " + rendered.page + " com confiança " + ocr.meanConfidence + " abaixo de 92; revisão visual obrigatória.");
      } catch (error) {
        pages.push({ page: rendered.page, text: "", extractionMode: "rendered_page_image_ocr", ocrUsed: true, ocrConfidence: 0, ocrWordCount: 0, ocrFailed: true, columnsSplit: false });
        warnings.push("Falha ao ler a imagem da página " + rendered.page + ": " + String(error?.message || error).slice(0, 180) + ". Página bloqueada para revisão.");
      }
    }
  } finally { await rm(tempDir, { recursive: true, force: true }); }
  if (pages.length !== pageCount) throw new Error("Cobertura incompleta de OCR por imagem: " + pages.length + "/" + pageCount + " páginas.");
  if (pages.some(page => page.ocrFailed || !page.text.trim())) warnings.push("Há páginas sem leitura OCR válida; não será usado texto alternativo extraído do documento.");
  if (pages.some(page => page.ocrConfidence < 92)) warnings.push("Uma ou mais páginas ficaram abaixo da confiança mínima de 92%; revisão humana obrigatória.");
  return { pages, warnings, pageCount, extractionSelection };
}

export async function importPdfToManifest({ pdfPath, metadata, preExtractedPages = null, preExtractionWarnings = [] }) {
  let inputHandle = null;
  let tempDir = null;
  try {
    // Open once and inspect the same descriptor; never stat and then reopen an
    // attacker-controlled path. The parser receives only a private immutable copy.
    const inputFlags = fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW || 0);
    inputHandle = await open(pdfPath, inputFlags);
    const stats = await inputHandle.stat();
    if (!stats.isFile() || stats.size < 8 || stats.size > MAX_PDF_BYTES) {
      throw new Error("PDF deve ser arquivo local entre 8 bytes e 25 MB.");
    }
    const header = await inputHandle.readFile();
    await inputHandle.close();
    inputHandle = null;
    if (header.length !== stats.size) {
      throw new Error("O PDF foi alterado durante a leitura; a importação foi interrompida.");
    }
    if (header.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new Error("O arquivo informado não possui assinatura PDF válida.");
    }
    const documentSha256 = sha256(header);
    tempDir = await mkdtemp(path.join(os.tmpdir(), "editalradar-pdf-input-"));
    const safePdfPath = path.join(tempDir, "validated-input.pdf");
    const outputFlags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL
      | (fsConstants.O_NOFOLLOW || 0);
    const safeHandle = await open(safePdfPath, outputFlags, 0o600);
    try {
      await safeHandle.writeFile(header);
      await safeHandle.sync();
    } finally {
      await safeHandle.close();
    }
  const isFgvBoard = /fgv/i.test(String(metadata.board || ""));
  // FGV PDFs commonly use "12." question markers. Accept them, but keep bare
  // option labels disabled to avoid treating prose as answer choices.
  const allowNumberedMultipleChoice = true;
  const allowBareOptions = !isFgvBoard;
  const extracted = Array.isArray(preExtractedPages)
    ? {
      pages: preExtractedPages,
      warnings: Array.isArray(preExtractionWarnings) ? preExtractionWarnings : [],
      pageCount: preExtractedPages.length,
      extractionSelection: {
        mode: "rendered_page_image_ocr",
        source: "rendered_page_images_only",
        nativePdfTextUsed: false,
        renderedDpi: 240,
        ocrPasses: [3, 6, 11]
      }
    }
    : await extractPdfPages(
      safePdfPath,
      metadata.question_format || "multiple_choice",
      {
        allowNumberedMultipleChoice,
        allowBareOptions,
        maxQuestionNumber: metadata.max_question_number ?? metadata.expected_question_count
      }
    );
  const { pages, warnings, extractionSelection } = extracted;
  if (!pages.length || pages.some((page, index) => Number(page.page) !== index + 1)) {
    throw new Error("As imagens OCR pré-extraídas não cobrem as páginas em ordem sequencial.");
  }
  const questionParsingDiagnostics = [];
  const questions = parseExamPages(pages, documentSha256, {
    questionFormat: metadata.question_format || "multiple_choice",
    allowNumberedMultipleChoice,
    allowBareOptions,
    diagnostics: questionParsingDiagnostics,
    preserveRejectedCandidates: true,
    maxQuestionNumber: metadata.max_question_number ?? metadata.expected_question_count
  });
  if (!questions.length) {
    throw new Error("Nenhum candidato de questão foi identificado. O PDF e as páginas sem reconhecimento precisam de revisão assistida.");
  }
  if (warnings.some((warning) => warning.startsWith("Limite de OCR aplicado"))) {
    warnings.push("A extração está incompleta; valide todas as páginas antes de inserir os itens no banco.");
  }
  const manifest = buildImportManifest(metadata, documentSha256, questions, warnings);
  manifest.extractionDiagnostics = pages.map(page => {
    const lines = String(page.text || "").replace(/\r/g, "").split("\n");
    const starts = [];
    for (let index = 0; index < lines.length; index += 1) {
      const candidate = parseQuestionStart(lines[index], metadata.question_format || "multiple_choice");
      if (candidate && candidate.number > 0) {
        starts.push({
          line: index + 1,
          number: candidate.number,
          style: candidate.style || "multiple_choice",
          acceptedByParser: (allowNumberedMultipleChoice || candidate.style !== "multiple_choice")
            && (candidate.style !== "bare_multiple_choice"
              || hasQuestionOptionSequenceAfterNumber(lines, index, {
                questionFormat: metadata.question_format || "multiple_choice",
                allowNumberedMultipleChoice,
                allowBareOptions
              }))
        });
      }
    }
    return {
      page: Number(page.page),
      characters: String(page.text || "").length,
      ocrUsed: Boolean(page.ocrUsed),
      ocrConfidence: Number(page.ocrConfidence) || 0,
      ocrWordCount: Number(page.ocrWordCount) || 0,
      ocrPsm: Number(page.ocrPsm) || null,
      ocrStructuralQuestionCount: Number(page.ocrStructuralQuestionCount) || 0,
      ocrStructuralOptionCount: Number(page.ocrStructuralOptionCount) || 0,
      ocrAttempts: Number(page.ocrAttempts) || 0,
      ocrFailed: Boolean(page.ocrFailed),
      circledOptionNormalization: page.circledOptionNormalization ? {
        attempted: page.circledOptionNormalization.attempted === true,
        applied: page.circledOptionNormalization.applied === true,
        markerCount: Number(page.circledOptionNormalization.markerCount) || 0,
        recognizedMarkerCount: Number(page.circledOptionNormalization.recognizedMarkerCount) || 0,
        geometricPassCount: Number(page.circledOptionNormalization.geometricPassCount) || 0,
        laneCount: Number(page.circledOptionNormalization.laneCount) || 0,
        reason: String(page.circledOptionNormalization.reason || "").slice(0, 100)
      } : null,
      ocrRecovery: page.ocrRecovery ? {
        attempted: Boolean(page.ocrRecovery.attempted),
        method: page.ocrRecovery.method || null,
        applied: Boolean(page.ocrRecovery.applied),
        reason: page.ocrRecovery.reason || null,
        originalQuestionNumbers: page.ocrRecovery.originalQuestionNumbers || [],
        recoveredQuestionNumbers: page.ocrRecovery.recoveredQuestionNumbers || [],
        newlyRecoveredQuestionNumbers: page.ocrRecovery.newlyRecoveredQuestionNumbers || [],
        originalPsm: page.ocrRecovery.originalPsm || null,
        recoveredPsm: page.ocrRecovery.recoveredPsm || null
      } : null,
      ocrRecoveryDecision: page.ocrRecoveryDecision ? {
        hasQuestionStartMarker: Boolean(page.ocrRecoveryDecision.hasQuestionStartMarker),
        structuralRecoveryNeeded: Boolean(page.ocrRecoveryDecision.structuralRecoveryNeeded),
        structuralQuestionCount: Number(page.ocrRecoveryDecision.structuralQuestionCount) || 0,
        wordCount: Number(page.ocrRecoveryDecision.wordCount) || 0,
        markerLines: Array.isArray(page.ocrRecoveryDecision.markerLines)
          ? page.ocrRecoveryDecision.markerLines.slice(0, 12).map(item => ({
            line: Number(item.line) || null,
            text: String(item.text || "").slice(0, 240),
            marker: item.marker ? {
              number: Number(item.marker.number) || null,
              style: item.marker.style || null
            } : null
          }))
          : []
      } : null,
      extractionMode: page.extractionMode || extractionSelection?.mode || "rendered_page_image_ocr",
      columnsSplit: Boolean(page.columnsSplit),
      columnBoundary: page.columnBoundary ?? null,
      columnGapVotes: page.columnGapVotes ?? 0,
      columnSplitRows: page.columnSplitRows ?? 0,
      columnSplitReason: page.columnSplitReason ?? null,
      leftHasItems: page.leftHasItems ?? null,
      rightHasItems: page.rightHasItems ?? null,
      layoutScore: page.layoutScore ?? extractionSelection?.layoutScore ?? null,
      rawScore: page.rawScore ?? extractionSelection?.rawScore ?? null,
      questionStartCandidates: starts,
      optionLabelLines: lines.reduce((count, line) =>
        count + (parseOption(line) || (allowBareOptions && parseBareOption(line)) ? 1 : 0), 0)
    };
  });
  manifest.extractionSelection = extractionSelection;
  manifest.questionParsingDiagnostics = questionParsingDiagnostics;
  manifest.qualityReview = buildExamIngestionQualityReview({
    pages,
    questions,
    diagnostics: questionParsingDiagnostics,
    expectedQuestionCount: metadata.expected_question_count,
    requireImageOcr: true
  });
  if (manifest.qualityReview.flags.length) {
    warnings.push("Revisão de qualidade necessária: " + manifest.qualityReview.flags.map(flag => flag.code).join(", ") + ".");
    manifest.warnings = warnings;
  }
  return manifest;
  } finally {
    if (inputHandle) await inputHandle.close().catch(() => {});
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  }
}

function parseArgs(argv) {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--pdf") result.pdfPath = argv[++index];
    else if (argv[index] === "--metadata") result.metadataPath = argv[++index];
    else if (argv[index] === "--out") result.outputPath = argv[++index];
    else if (argv[index] === "--help" || argv[index] === "-h") result.help = true;
    else throw new Error("Argumento desconhecido: " + argv[index]);
  }
  return result;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Uso: node scripts/import-official-exam-pdf.mjs --pdf prova.pdf --metadata prova.json [--out manifesto.json]");
    return;
  }
  if (!args.pdfPath || !args.metadataPath) {
    throw new Error("Informe --pdf e --metadata. Use --help para ver o formato.");
  }
  const metadata = JSON.parse(await readFile(args.metadataPath, "utf8"));
  const manifest = await importPdfToManifest({ pdfPath: args.pdfPath, metadata });
  const output = JSON.stringify(manifest, null, 2) + "\n";
  if (args.outputPath) {
    await writeFile(args.outputPath, output, { encoding: "utf8", flag: "wx" });
    console.log("Manifesto criado em " + args.outputPath + " com " + manifest.imports.length + " questão(ões) em revisão.");
  } else {
    process.stdout.write(output);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error?.message || String(error));
    process.exitCode = 1;
  });
}
