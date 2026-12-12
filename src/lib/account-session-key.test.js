import { describe, expect, it } from "vitest";
import { getAccountSessionKey } from "./account-session-key.js";

describe("admin account session key", () => {
  it("keeps the component instance stable for the same account", () => {
    expect(getAccountSessionKey("user-a")).toBe(
      getAccountSessionKey("user-a"),
    );
  });

  it("creates a new component identity when the account changes", () => {
    expect(getAccountSessionKey("user-a")).not.toBe(
      getAccountSessionKey("user-b"),
    );
  });

  it("uses one anonymous identity for missing or blank accounts", () => {
    expect(getAccountSessionKey(null)).toBe("account:anonymous");
    expect(getAccountSessionKey("   ")).toBe("account:anonymous");
  });
});
