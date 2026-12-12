import { normalizeTopicIdentity } from "./topic-identity.js";

const DAY_MS = 24 * 60 * 60 * 1000;

function toTimestamp(value) {
  const timestamp = Date.parse(value || "");
  return Number.isFinite(timestamp) ? timestamp : null;
}

export function buildTopicMastery({
  questions = [],
  attempts = [],
  now = Date.now(),
} = {}) {
  const latest = new Map();
  for (const attempt of attempts) {
    if (!attempt?.questionId) continue;
    const id = String(attempt.questionId),
      previous = latest.get(id);
    const at = toTimestamp(attempt.at);
    const previousAt = toTimestamp(previous?.at);
    if (!previous || (at !== null && (previousAt === null || at >= previousAt)))
      latest.set(id, attempt);
  }
  const topics = new Map();
  const rowFor = (question) => {
    const { discipline, topic, key } = normalizeTopicIdentity(question);
    if (!topics.has(key))
      topics.set(key, {
        discipline,
        topic,
        attempts: 0,
        correct: 0,
        wrong: 0,
        unanswered: 0,
        lastActivity: null,
        questionCount: 0,
        questionIds: [],
      });
    return topics.get(key);
  };
  for (const question of questions) {
    const row = rowFor(question);
    row.questionCount++;
    row.questionIds.push(String(question.id));
    const attempt = latest.get(String(question.id));
    if (!attempt) {
      row.unanswered++;
      continue;
    }
    row.attempts++;
    if (attempt.correct === true) row.correct++;
    else row.wrong++;
  ¶»§q«^