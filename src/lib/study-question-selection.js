export function resolveStudyQuestion({
  filtered = [],
  index = 0,
  pinnedQuestion = null,
} = {}) {
  if (pinnedQuestion) return pinnedQuestion;
  if (!filtered.length) return null;
  const safeIndex = Number.isInteger(index) ? index : 0;
  return filtered[
    ((safeIndex % filtered.length) + filtered.length) % filtered.length
  ];
}

export function getNextStudyQuestionIndex({
  filtered = [],
  currentQuestionId,
  index = 0,
} = {}) {
  const currentIndex = filtered.findIndex(
    (question) => String(question.id) === String(currentQuestionId),
  );
  if (currentIndex >= 0) return currentIndex + 1;
  return Math.max(
    0,
    Math.min(Number.isInteger(index) ? index : 0, filtered.length),
  );
}
