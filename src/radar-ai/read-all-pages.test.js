import { describe, expect, it } from "vitest";
import { readAllPages } from "./read-all-pages.js";

function queryFor(rows, calls, pageSize) {
  return () => ({
    range(from, to) {
      calls.push([from, to]);
      return Promise.resolve({ data: rows.slice(from, to + 1), error: null });
    },
  });
}

describe("readAllPages", () => {
  it("reads every page, including an exact page-size multiple", async () => {
    const rows = Array.from({ length: 6 }, (_, id) => ({ id }));
    const calls = [];
    await expect(readAllPages(queryFor(rows, calls, 3), { pageSize: 3 })).resolves.toEqual(rows);
    expect(calls).toEqual([[0, 2], [3, 5], [6, 8]]);
  });

  it("fails closed when the safety page ceiling is reached", async () => {
    const calls = [];
    await expect(readAllPages(queryFor(Array.from({ length: 8 }, (_, id) => ({ id })), calls, 2), {
      pageSize: 2, maxPages: 2,
    })).rejects.toThrow(/resultado incompleto recusado/);
  });

  it("propagates database errors", async () => {
    await expect(readAllPages(() => ({ range: async () => ({ data: null, error: new Error("db offline") }) })))
      .rejects.toThrow("db offline");
  });
});
