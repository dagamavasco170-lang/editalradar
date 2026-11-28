# Radar AI — teacher-style recovery

This deterministic layer turns a wrong answer into a structured recovery plan: probable error category, explanation, retrieval practice, and transfer practice.

- It uses the question prompt, explanation, optional misconception clue, and recent topic stats.
- Error labels are heuristics, not definitive diagnoses of the student's cognition.
- When the question has no explanation, the tutor tells the learner to consult a reliable source rather than fabricate content.
- Recovery: rebuild the rule, retrieve it without looking, and solve three different questions from the same topic.
- This is not an LLM or model training. It is an explainable scaffold for a future AI tutor.

This branch is based directly on `main`, with the adaptive tutor and StudyArea integration already present.
