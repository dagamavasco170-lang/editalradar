import { describe, expect, it } from "vitest";
import { getStudyAnswerCheckErrorMessage } from "./study-answer-check-error.js";

describe("getStudyAnswerCheckErrorMessage", () => {
  it("explains the server cooldown without exposing answer data", () => {
    expect(getStudyAnswerCheckErrorMessage({ code: "55000" })).toMatch(
      /cinco minutos/,
    );
  });

  it("asks the user to authenticate again when the session is invalid", () => {
    expect(
      getStudyAnswerCheckErrorMessage({
        code: "42501",
        message: "Sessão autenticada obrigatória.",
      }),
    ).toMatch(/Entre novamente/);
  });

  it("does not mislabel an invalid attempt as an expired session", () => {
    expect(
      getStudyAnswerCheckErrorMessage({
        code: "42501",
        message: "Tentativa inexistente ou vinculada a outra questão/conta.",
      }),
    ).toMatch(/tentativa de correção não é mais válida/i);
  });

  it("explains expired attempts", () => {
    expect(getStudyAnswerCheckErrorMessage({ code: "P0001" })).toMatch(
      /expirou/,
    );
  });

  it("keeps unknown backend details hidden", () => {
    expect(
      getStudyAnswerCheckErrorMessage({
        code: "XX000",
        message: "private SQL detail",
      }),
    ).toBe(
      "Não foi possível corrigir esta questão agora. Verifique sua conexão e tente novamente.",
    );
  });
});
