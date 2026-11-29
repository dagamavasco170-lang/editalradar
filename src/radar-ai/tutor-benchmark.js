import { evaluateTutorAnswer } from "./evaluation.js";

/**
 * Runs the deterministic tutor contract benchmark over supplied, reviewed fixtures.
 * This does not call an LLM and must not be reported as a model-accuracy benchmark.
 */
export function runTutorBenchmark(cases = []) {
  const results = cases.map(testCase => {
    const evaluation = evaluateTutorAnswer(testCase.answer, testCase.sources ?? []);
    const expected = testCase.expected ?? "pass";
    const observed = evaluation.passed ? "pass" : "block";
    return {
      id: testCase.id,
      expected,
      observed,
      passed: observed === expected,
      issues: evaluation.issues,
      metrics: evaluation.metrics,
    };
  });
  const passed = results.filter(result => result.passed).length;
  return {
    passed: passed === results.length,
    metrics: {
      cases: results.length,
      passed,
      failed: results.length - passed,
      passRate: results.length ? passed / results.length : 0,
    },
    results,
    limitations: ["Fixture benchmark only: no model is invoked and no factual-accuracy or learning-outcome score is produced."],
  };
}
