# Unified learning engine

The unified engine composes the existing learner profile and adaptive question selector instead of replacing them. The existing StudyArea integration adapter converts question-bank history to the normalized engine input and exposes its results to the study experience.

## Canonical output
- Topic mastery, confidence and weighted accuracy from `learning-profile`.
- Recommendations from the same profile, annotated with available question counts and an `actionable` flag.
- Adaptive next-step and next-question selection from the existing tutor core.
- Invalid attempt records surfaced for inspection.
- Existing question-level mastery, seven-day activity, spaced-review intervals, adaptive sessions and daily goals are exposed by the same integration contract.
- The study experience passes its current subject, workload and selected days into that contract; legacy mastery and session-allocation rules remain unchanged.

## Study experience integration
- `buildRadarLearningInsights` adapts existing question-bank attempts and question records without changing persisted data formats.
- StudyArea consumes the resulting profile for adaptive study sessions and uses its topic priorities when selecting the next question from the already-filtered question plan.
- Questions without a recognizable answer key are excluded from the engine's automatic next-question pool.
- Existing question filters and question-bank records remain authoritative.

## Guardrails
- This is deterministic analytics, not a trained AI model.
- Sparse evidence remains insufficient; malformed attempts are rejected by the existing profile validator.
- No question or answer key is generated or modified.
- A recommendation with no available questions is marked non-actionable.
- The engine does not validate the factual correctness of existing questions or answer keys.
