const ALLOWED_PATHS = new Set([
  "/rest/v1/study_exam_question_imports",
  "/rest/v1/radar_ai_training_examples",
]);

export function createReadOnlyExportFetch(projectUrl, fetchImplementation = globalThis.fetch) {
  const expectedOrigin = new URL(projectUrl).origin;
  if (typeof fetchImplementation !== "function") {
    throw new TypeError("A fetch implementation is required.");
  }

  return (input, init = {}) => {
    const requestMethod = typeof Request !== "undefined" && input instanceof Request
      ? input.method
      : "GET";
    const method = String(init.method || requestMethod).toUpperCase();
    if (method !== "GET" && method !== "HEAD") {
      throw new Error(`Exportação somente leitura bloqueou método HTTP ${method}.`);
    }

    const requestUrl = new URL(
      typeof Request !== "undefined" && input instanceof Request ? input.url : String(input),
    );
    if (requestUrl.origin !== expectedOrigin || !ALLOWED_PATHS.has(requestUrl.pathname)) {
      throw new Error("Exportação bloqueou uma URL fora das duas tabelas autorizadas do EditalRadar.");
    }
    return fetchImplementation(input, init);
  };
}
