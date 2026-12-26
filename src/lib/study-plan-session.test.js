import { describe, expect, it, vi } from "vitest";
import {
  buildStudyPlanProgress,
  isStudyPlanStateOwnedByUser,
  resolveStudyPlanState,
  updateStudyPlanState,
} from "./study-plan-session.js";

describe("study plan account isolation", () => {
  it("loads the active account plan instead of reusing the previous account state", () => {
    const loadPlan = vi.fn((userId) => ({
      hours: userId === "user-b" ? 15 : 10,
    }));
    const previousState = {
      userId: "user-a",
      data: { hours: 5, days: ["Seg"] },
    };
    const resolved = resolveStudyPlanState(previousState, "user-b", loadPlan);

    expect(resolved).toEqual({ userId: "user-b", data: { hours: 15 } });
    expect(loadPlan).toHaveBeenCalledTimes(1);
    expect(loadPlan).toHaveBeenCalledWith("user-b");
    expect(isStudyPlanStateOwnedByUser(previousState, "user-b")).toBe(false);
  });

  it("does not permit a stale account state to be persisted for another account", () => {
    const staleState = { userId: "user-a", data: { hours: 5 } };
    expect(isStudyPlanStateOwnedByUser(staleState, "user-b")).toBe(false);
    expect(isStudyPlanStateOwnedByUser(staleState, "user-a")).toBe(true);
  });

  it("updates the active account plan without carrying over the previous account data", () => {
    const loadPlan = vi.fn(() => ({
      hours: 15,
      days: ["Seg", "Qua"],
      done: [],
    }));
    const previousState = {
      userId: "user-a",
      data: { hours: 5, days: ["Dom"], done: ["Dom-1"] },
    };
    const updated = updateStudyPlanState(
      previousState,
      "user-b",
      { hours: 20 },
      loadPlan,
    );

    expect(updated).toEqual({
      userId: "user-b",
      data: { hours: 20, days: ["Seg", "Qua"], done: [] },
    });
    expect(loadPlan).toHaveBeenCalledTimes(1);
    expect(loadPlan).toHaveBeenCalledWith("user-b");
  });

  it("preserves the active account state when updating its own plan", () => {
    const loadPlan = vi.fn();
    const currentState = {
      userId: "user-a",
      data: { hours: 10, days: ["Seg"], done: [] },
    };

    expect(
      updateStudyPlanState(currentState, "user-a", { hours: 8 }, loadPlan),
    ).toEqual({
      userId: "user-a",
      data: { hours: 8, days: ["Seg"], done: [] },
    });
    expect(loadPlan).not.toHaveBeenCalled();
  });

  it("summarizes completed sessions and minutes while ignoring stale IDs", () => {
    expect(
      buildStudyPlanProgress({
        sessions: [
          { id: "seg-portugues", minutes: 60 },
          { id: "qua-direito", minutes: 30 },
          { id: "sab-revisao", minutes: 45 },
          { id: "sessao-invalida", minutes: "indefinido" },
        ],
        completedSessionIds: ["seg-portugues", "sessao-antiga"],
      }),
    ).toEqual({
      completedSessions: 1,
      totalSessions: 4,
      completedMinutes: 60,
      plannedMinutes: 135,
      percent: 44,
      metric: "minutes",
    });
  });

  it("returns a safe zero state when no valid weekly duration exists", () => {
    expect(
      buildStudyPlanProgress({
        sessions: [],
        completedSessionIds: ["sessao-antiga"],
      }),
    ).toEqual({
      completedSessions: 0,
      totalSessions: 0,
      completedMinutes: 0,
      plannedMinutes: 0,
      percent: 0,
      metric: "sessions",
    });
  });

  it("handles malformed input and zero-minute sessions without invalid percentages", () => {
    expect(
      buildStudyPlanProgress({
        sessions: [{ minutes: 0 }, { id: "completed", minutes: -10 }, null],
        completedSessionIds: ["completed", "", 99],
      }),
    ).toEqual({
      completedSessions: 1,
      totalSessions: 3,
      completedMinutes: 0,
      plannedMinutes: 0,
      percent: 33,
      metric: "sessions",
    });
    expect(
      buildStudyPlanProgress({
        sessions: null,
        completedSessionIds: null,
      }),
    ).toEqual({
      completedSessions: 0,
      totalSessions: 0,
      completedMinutes: 0,
      plannedMinutes: 0,
      percent: 0,
      metric: "sessions",
    });
  });
});
