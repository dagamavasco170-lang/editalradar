import assert from "node:assert/strict";
import { createClient } from "@supabase/supabase-js";

const url = process.env.SUPABASE_RATE_LIMIT_URL;
const serviceKey = process.env.SUPABASE_RATE_LIMIT_SERVICE_KEY;

if (!url || !serviceKey) {
  throw new Error(
    "Local Supabase rate-limit integration credentials are missing.",
  );
}

const supabase = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const userId = crypto.randomUUID();

const responses = await Promise.all(
  Array.from({ length: 24 }, () =>
    supabase.rpc("consume_study_question_explanation_rate_limit", {
      p_user_id: userId,
      p_limit: 8,
      p_window_seconds: 60,
    }),
  ),
);

for (const response of responses) {
  assert.equal(
    response.error,
    null,
    "rate-limit RPC must complete without errors",
  );
}

const allowed = responses.filter((response) => response.data === true).length;
const denied = responses.filter((response) => response.data === false).length;

assert.equal(allowed, 8, "exactly eight concurrent requests must be admitted");
assert.equal(denied, 16, "all remaining concurrent requests must be rejected");

const followUp = await supabase.rpc(
  "consume_study_question_explanation_rate_limit",
  {
    p_user_id: userId,
    p_limit: 8,
    p_window_seconds: 60,
  },
);
assert.equal(followUp.error, null);
assert.equal(
  followUp.data,
  false,
  "a later request must remain blocked in the same window",
);

const otherUser = await supabase.rpc(
  "consume_study_question_explanation_rate_limit",
  {
    p_user_id: crypto.randomUUID(),
    p_limit: 8,
    p_window_seconds: 60,
  },
);
assert.equal(otherUser.error, null);
assert.equal(
  otherUser.data,
  true,
  "another user must have an independent budget",
);

console.log(
  "PASS · 24 concurrent RPC calls admitted exactly 8 requests for one user.",
);
