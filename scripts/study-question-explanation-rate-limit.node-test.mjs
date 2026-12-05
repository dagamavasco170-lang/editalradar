import test from "node:test";
import assert from "node:assert/strict";
import {
  consumeStudyQuestionExplanationRateLimit,
} from "../supabase/functions/study-question-explanation/rate-limit.js";

test(
  "uses the shared database RPC with the authenticated user and configured window",
  async () => {
    const calls = [];
    const result = await consumeStudyQuestionExplanationRateLimit(
      {
        async rpc(name, args) {
          calls.push({ name, args });
          return { data: true, error: null };
        },
      },
      "user-123",
    );

    assert.deepEqual(result, { allowed: true, unavailable: false });
    assert.deepEqual(calls, [
      {
        name: "consume_study_question_explanation_rate_limit",
        args: {
          p_user_id: "user-123",
          p_limit: 8,
          p_window_seconds: 60,
        },
      },
    ]);
  },
);

test(
  "returns a rate-limit denial without treating it as an infrastructure error",
  async () => {
    const result = await consumeStudyQuestionExplanationRateLimit(
      {
        async rpc() {
          return { data: false, error: null };
        },
      },
      "user-123",
    );

    assert.deepEqual(result, { allowed: false, unavailable: false });
  },
);

test(
  "fails closed when the database rate limiter returns an error",
  async () => {
    const result = await consumeStudyQuestionExplanationRateLimit(
      {
        async rpc() {
          return { data: null, error: new Error("database unavailable") };
        },
      },
      "user-123",
    );

    assert.deepEqual(result, { allowed: false, unavailable: true });
  },
);

test(
  "fails closed when the RPC transport throws",
  async () => {
    const result = await consumeStudyQuestionExplanationRateLimit(
      {
        async rpc() {
          throw new Error("network unavailable");
        },
      },
      "user-123",
    );

    assert.deepEqual(result, { allowed: false, unavailable: true });
  },
);
