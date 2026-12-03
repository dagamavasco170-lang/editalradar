const ALLOWED_TABLE_PATHS = new Set([
  "/rest/v1/study_exam_question_imports",
  "/rest/v1/radar_ai_training_examples",
]);
const ALLOWED_STORAGE_LIST_PATH = "/storage/v1/object/list/official-exam-question-images";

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
    const requestUrl = new URL(
      typeof Request !== "undefined" && input instanceof Request ? input.url : String(input),
    );
    if (requestUrl.origin !== expectedOrigin) {
      throw new Error("Exportação bloqueou uma origem fora do projeto EditalRadar.");
    }

    const isAllowedTableRead = ALLOWED_TABLE_PATHS.has(requestUrl.pathname)
      && (method === "GET" || method === "HEAD");
    // Supabase Storage implements object listing as POST, but this exact
    // endpoint is read-only: it lists names in one private bucket and cannot
    // upload, update, download, or delete objects.
    const isAllowedPrivateImageListing = requestUrl.pathname === ALLOWED_STORAGE_LIST_PATH
      && method === "POST";
    if (!isAllowedTableRead && !isAllowedPrivateImageListing) {
      throw new Error("Exportação bloqueou método ou rota fora da allowlist somente leitura.");
    }
    return fetchImplementation(input, init);
  };
}
