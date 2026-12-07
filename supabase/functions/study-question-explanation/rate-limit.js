/**
 * Uses the database-backed sliding window shared by every Edge Function isolate.
 * Failures are reported separately so callers can fail closed instead of calling Gemini.
 */
export async function consumeStudyQuestionExplanationRateLimit(
  service,
  userId,
) {
  try {
    const { data, error } = await service.rpc(
      "consume_study_question_explanation_rate_limit",
      {
        p_user_id: userId,
        p_limit: 8,
        p_window_seconds: 60,
      },
    );

    if (error) return { allowed: false, unavailable: true };
    return { allowed: data === true, unavailable: false };
  } catch {
    return { allowed: false, unavailable: true };
  }
}
