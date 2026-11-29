import { evaluateTutorAnswer } from "./evaluation.js";

const DIMENSIONS = ["discipline", "topic", "difficulty", "examBoard"];

function normalizeDimension(value) {
  const normalized = String(value ?? "").trim();
  return normalized || "Não classificada";
}

function summarize(results) {
  const passed = results.filter(result => result.passed).length;
  return {
    cases: results.length,
    passed,
    failed: results.length - passed,
    passRate: results.length ? passed / results.length : 0,
  };
}

function groupByDimension(results, dimension) {
  const groups = new Map();
  for (const result of results) {
    const key = result.dimensions[dimension];
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(result);
  }
  return Object.fromEntries(
    [...groups.entries()]
      .sort(([a], [b]) => a.localeCompare(b, "pt-BR"))
      .map(([key, group]) => [key, summarize(group)]),
  );
}

/**
 * Runs deterministic contract checks over reviewed fixtures.
 * This does not call an LLM and is not a model-accuracy benchmark.
 */
export function runTutorBenchmark(cases = []) {
  const results = cases.map((testCase, index) => {
    const evaluation = evaluateTutorAnswer(testCase.answer, testCase.sources ?? []);
    const expected = testCase.expected ?? "pass";
    const observed = evaluation.passed ? "pass" : "block";
    const metadata = testCase.metadata ?? {};
    return {
      id: testCase.id ?? `case-${index + 1}`,
      expected,
      observed,
      passed: observed === expected,
      dimensions: Object.fromEntries(
        DIMENSIONS.map(dimension => [dimension, normalizeDimension(metadata[dimension])]),
      ),
      issues: evaluation.issues,
      metrics: evaluation.metrics,
    };
  });
  const summary = summarize(results);
  return {
    passed: summary.failed === 0,
    metrics: {
      ...summary,
      byDimension: Object.fromEntries(
        DIMENSIONS.map(dimension => [dimension, groupByDimension(results, dimension)]),
      ),
    },
    results,
    limitations: [
      "Fixture benchmark only: no model is invoked and no factual-accuracy, semantic-entailment, teaching-effectiveness or learning-outcome score is produced.",
      "Dimension groups describe only the supplied fixture sample; they are not representative performance estimates unless the dataset is curated and its sampling method is documented.",
      "Human subject-matter review remains required for factual correctness, legal currency, answer-key validity and pedagogical quality.",
    ],
  };
}
