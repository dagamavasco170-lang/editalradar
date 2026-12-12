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
