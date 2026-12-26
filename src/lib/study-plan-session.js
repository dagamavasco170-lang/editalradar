/**
 * Keeps persisted study plans scoped to the account that owns their state.
 * A stale state from a previous account must never be written under a new key.
 */
export function resolveStudyPlanState(state, userId, loadPlan) {
  if (state?.userId === userId) return state;
  return { userId, data: loadPlan(userId) };
}

export function updateStudyPlanState(state, userId, patch, loadPlan) {
  const current = resolveStudyPlanState(state, userId, loadPlan);
  return { userId, data: { ...current.data, ...patch } };
}

export function isStudyPlanStateOwnedByUser(state, userId) {
  return state?.userId === userId;
}

/**
 * Summarizes completion of the currently generated weekly sessions.
 * Stale completion IDs are ignored when a plan is recalculated.
 */
export function buildStudyPlanProgress({
  sessions = [],
  completedSessionIds = [],
} = {}) {
  const validSessions = Array.isArray(sessions) ? sessions : [];
  const completed = new Set(
    Array.isArray(completedSessionIds)
      ? completedSessionIds.filter(
          (id) => typeof id === "string" && id.length > 0,
        )
      : [],
  );
  let completedSessions = 0;
  let completedMinutes = 0;
  let plannedMinutes = 0;

  for (const session of validSessions) {
    const rawMinutes = Number(session?.minutes);
    const minutes =
      Number.isFinite(rawMinutes) && rawMinutes > 0
        ? Math.floor(rawMinutes)
        : 0;
    plannedMinutes += minutes;

    if (session?.id && completed.has(String(session.id))) {
      completedSessions += 1;
      completedMinutes += minutes;
    }
  }

  const metric = plannedMinutes > 0 ? "minutes" : "sessions";
  const percent =
    metric === "minutes"
      ? Math.round((completedMinutes / plannedMinutes) * 100)
      : validSessions.length
        ? Math.round((completedSessions / validSessions.length) * 100)
        : 0;

  return {
    completedSessions,
    totalSessions: validSessions.length,
    completedMinutes,
    plannedMinutes,
    percent,
    metric,
  };
}
