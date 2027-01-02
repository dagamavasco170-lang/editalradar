import { describe, expect, it } from "vitest";
import { summarizeTutorError } from "./error-diagnostics.js";

describe("tutor error diagnostics", () => {
  it("preserves allowlisted error metadata", () => {
    const error = new TypeError("database rejected a sensitive request");
    Object.assign(error, { code: "23505", status: 503 });

    expect(summarizeTutorError(error)).toEqual({
      name: "TypeError",
      code: "23505",
      status: 503,
    });
  });

  it("preserves allowlisted network and PostgREST codes", () => {
    const networkError = new Error("connection failed");
    Object.assign(networkError, { code: "ECONNRESET", statusCode: 429 });
    const postgrestError = new Error("request failed");
    Object.assign(postgrestError, { code: "PGRST116" });

    expect(summarizeTutorError(networkError)).toEqual({
      name: "Error",
      code: "ECONNRESET",
      status: 429,
    });
    expect(summarizeTutorError(postgrestError)).toEqual({
      name: "Error",
      code: "PGRST116",
    });
  });

  it("never emits arbitrary exception messages or stacks", () => {
    const error = new Error(
      "student@example.com CPF 123.456.789-00 " +
        "question text: held without sleep under police custody",
    );
    error.stack = "student@example.com 123.456.789-00";

    expect(summarizeTutorError(error)).toEqual({ name: "Error" });
  });

  it("sanitizes Supabase candidate persistence errors for diagnostic logs", () => {
    const privateMarker = "private-candidate-error-details-must-not-be-logged";
    const error = new Error(privateMarker);
    Object.assign(error, {
      code: "23505",
      status: 409,
      details: privateMarker,
      hint: privateMarker,
    });

    const diagnostic = summarizeTutorError(error);

    expect(diagnostic).toEqual({
      name: "Error",
      code: "23505",
      status: 409,
    });
    expect(JSON.stringify(diagnostic)).not.toContain(privateMarker);
  });

  it("rejects untrusted names, codes and invalid status values", () => {
    const error = new Error("user-provided message");
    Object.assign(error, {
      name: "StudentName123",
      code: "student@example.com",
      status: 700,
      statusCode: 200,
    });

    expect(summarizeTutorError(error)).toEqual({
      name: "UnknownError",
    });
    expect(summarizeTutorError("unexpected failure")).toEqual({
      name: "UnknownError",
    });
  });
});
