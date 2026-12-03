import { describe, expect, it, vi } from "vitest";
import { createReadOnlyExportFetch } from "./read-only-export-fetch.js";

const PROJECT_URL = "https://xrdtqbatynoofkjtjgeq.supabase.co";
const STORAGE_LIST_URL = `${PROJECT_URL}/storage/v1/object/list/official-exam-question-images`;

describe("read-only benchmark export fetch", () => {
  it("allows GET/HEAD to the two source tables only", async () => {
    const fetchImplementation = vi.fn().mockResolvedValue({ ok: true });
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    await guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports?select=id`);
    await guardedFetch(`${PROJECT_URL}/rest/v1/radar_ai_training_examples?select=source_question_id`);
    await guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports?select=id`, { method: "HEAD" });
    expect(fetchImplementation).toHaveBeenCalledTimes(3);
  });

  it("allows POST only for listing objects in the private official-image bucket", async () => {
    const fetchImplementation = vi.fn().mockResolvedValue({ ok: true });
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    await guardedFetch(STORAGE_LIST_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prefix: "a".repeat(64), limit: 1000 }),
    });
    expect(fetchImplementation).toHaveBeenCalledTimes(1);
  });

  it("blocks writes, unrelated storage routes, other buckets, and unapproved tables", async () => {
    const fetchImplementation = vi.fn();
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    expect(() => guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports`, { method: "POST" }))
      .toThrow(/allowlist somente leitura/);
    expect(() => guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports`, { method: "DELETE" }))
      .toThrow(/allowlist somente leitura/);
    expect(() => guardedFetch(`${PROJECT_URL}/storage/v1/object/upload/official-exam-question-images`, { method: "POST" }))
      .toThrow(/allowlist somente leitura/);
    expect(() => guardedFetch(`${PROJECT_URL}/storage/v1/object/list/another-bucket`, { method: "POST" }))
      .toThrow(/allowlist somente leitura/);
    expect(() => guardedFetch(`${PROJECT_URL}/rest/v1/user_data?select=*`))
      .toThrow(/allowlist somente leitura/);
    expect(() => guardedFetch("https://attacker.example/rest/v1/study_exam_question_imports"))
      .toThrow(/origem fora do projeto/);
    expect(fetchImplementation).not.toHaveBeenCalled();
  });
});
