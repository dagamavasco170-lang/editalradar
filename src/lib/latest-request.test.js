import { describe, expect, it } from "vitest";
import { createLatestRequestGuard } from "./latest-request.js";

describe("latest request guard", () => {
  it("ignores an earlier response after a newer request starts", () => {
    const guard = createLatestRequestGuard();
    const earlierRequest = guard.begin();
    const latestRequest = guard.begin();

    expect(guard.isCurrent(earlierRequest)).toBe(false);
    expect(guard.isCurrent(latestRequest)).toBe(true);
  });

  it("invalidates pending responses when the owning session changes", () => {
    const guard = createLatestRequestGuard();
    const pendingRequest = guard.begin();

    guard.invalidate();

    expect(guard.isCurrent(pendingRequest)).toBe(false);
  });

  it("allows a later request after invalidation", () => {
    const guard = createLatestRequestGuard();
    const oldRequest = guard.begin();
    guard.invalidate();
    const newRequest = guard.begin();

    expect(guard.isCurrent(oldRequest)).toBe(false);
    expect(guard.isCurrent(newRequest)).toBe(true);
  });
});
