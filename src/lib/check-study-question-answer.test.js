import { describe, expect, it, vi } from "vitest";
import { checkDatabaseStudyQuestionAnswer } from "./check-study-question-answer.js";

const questionId = 42;
const attemptId = "123e4567-e89b-42d3-a456-426614174000";

function clientWith(...responses) {
  const rpc = vi.fn();
  for (const response of responses) rpc.mockResolvedValueOnce(response);
  return { rpc };
}

describe("checkDatabaseStudyQuestionAnswer", () => {
  it("emits a server attempt before checking the selected answer", async () => {
    const client = clientWith(
      {
        data: {
          attempts: [{ question_id: questionId, attempt_id: attemptId }],
        },
        error: null,
      },
      {
        data: {
          correct: true,
          explanation: "Explicação oficial.",
          replayed: false,
        },
        error: null,
      },
    );

    await expect(
      checkDatabaseStudyQuestionAnswer(client, questionId, "b"),
    ).resolves.toEqual({
      correct: true,
      explanation: "Explicação oficial.",
      replayed: false,
      attemptId,
    });

    expect(client.rpc).toHaveBeenNthCalledWith(
      1,
      "begin_study_question_answer_attempts",
      { p_question_ids: [questionId] },
    );
    expect(client.rpc).toHaveBeenNthCalledWith(
      2,
      "check_study_question_answer",
      {
        p_question_id: questionId,
        p_selected_answer: "b",
        p_attempt_id: attemptId,
      },
    );
  });

  it("does not call the answer endpoint when attempt issuance fails", async () => {
    const error = new Error("cooldown");
    const client = clientWith({ data: null, error });
    await expect(
      checkDatabaseStudyQuestionAnswer(client, questionId, "a"),
    ).rejects.toBe(error);
    expect(client.rpc).toHaveBeenCalledTimes(1);
  });

  it("rejects a missing or malformed server attempt", async () => {
    const client = clientWith({
      data: {
        attempts: [{ question_id: questionId, attempt_id: "invalid" }],
      },
      error: null,
    });
    await expect(
      checkDatabaseStudyQuestionAnswer(client, questionId, "a"),
    ).rejects.toThrow("não emitiu uma tentativa válida");
    expect(client.rpc).toHaveBeenCalledTimes(1);
  });

  it("rejects malformed answer-check responses", async () => {
    const client = clientWith(
      {
        data: {
          attempts: [{ question_id: questionId, attempt_id: attemptId }],
        },
        error: null,
      },
      { data: { explanation: "sem resultado" }, error: null },
    );
    await expect(
      checkDatabaseStudyQuestionAnswer(client, questionId, "a"),
    ).rejects.toThrow("Gabarito indisponível");
  });
});
