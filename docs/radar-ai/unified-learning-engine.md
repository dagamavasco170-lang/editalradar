# Unified learning engine

The unified engine composes the existing learner profile and adaptive question selector instead of replacing them.

## Canonical output
- Topic mastery, confidence and weighted accuracy from `learning-profile`.
- Recommendations from the same profile, annotated with available question counts and an `actionable` flag.
- Adaptive next-step and next-question selection from the existing tutor core.
- Invalid attempt records surfaced for inspection.

## Guardrails
- This is deterministic analytics, not a trained AI model.
- Sparse evidence remains insufficient; malformed attempts are rejected by the existing profile validator.
- No question or answer key is generated or modified.
- A recommendation with no available questions is marked non-actionable.
- Existing module contracts remain untouched; adoption by UI/services should happen in a follow-up integration PR after review.
