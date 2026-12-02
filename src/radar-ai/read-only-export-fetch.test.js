import { describe, expect, it, vi } from "vitest";
import { createReadOnlyExportFetch } from "./read-only-export-fetch.js";

const PROJECT_URL = "https://xrdtqbatynoofkjtjgeq.supabase.co";

describe("read-only benchmark export fetch", () => {
  it("allows GET to the two source tables only", async () => {
    const fetchImplementation = vi.fn().mockResolvedValue(new Response("[]"));
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    await guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports?select=id`);
    await guardedFetch(`${PROJECT_URL}/rest/v1/radar_ai_training_examples?select=source_question_id`);
    expect(fetchImplementation).toHaveBeenCalledTimes(2);
  });

  it("blocks write methods even when a Request object carries the method", async () => {
    const fetchImplementation = vi.fn();
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    const request = new Request(`${PROJECT_URL}/rest/v1/study_exam_question_imports`, { method: "POST" });
    await expect(guardedFetch(request)).rejects.toThrow(/bloqueou método HTTP POST/);
    await expect(guardedFetch(`${PROJECT_URL}/rest/v1/study_exam_question_imports`, { method: "DELETE" }))
      .rejects.toThrow(/bloqueou método HTTP DELETE/);
    expect(fetchImplementation).not.toHaveBeenCalled();
  });

  it("blocks every table outside the explicit allowlist", async () => {
    const fetchImplementation = vi.fn();
    const guardedFetch = createReadOnlyExportFetch(PROJECT_URL, fetchImplementation);
    await expect(guardedFetch(`${PROJECT_URL}/rest/v1/user_data?select=*`)).rejects.toThrow(/duas tabelas autorizadas/);
    await expect(guardedFetch("https://attacker.example/rest/v1/study_exam_question_imports")).rejects.toThrow(/duas tabelas autorizadas/);
    expect(fetchImplementation).not.toHaveBeenCalled();
  });
});
