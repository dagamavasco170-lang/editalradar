import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import TutorPanel from "./TutorPanel.jsx";

const question = {
  databaseId: 42,
  discipline: "Direito Administrativo",
  topic: "Princípios",
  prompt: "Qual princípio está previsto no art. 37?",
  board: "FGV",
  examName: "Prova de teste",
  examYear: 2026,
};

const approved = {
  status: "approved",
  answer: { text: "A legalidade vincula a Administração." },
  source: { title: "Prova de teste", url: "https://example.com/prova.pdf" },
};

const pending = {
  status: "pending-human-review",
  message: "Sua explicação está aguardando revisão humana.",
};

function submitQuestion(invoke) {
  render(
    <TutorPanel
      question={question}
      authClient={{ functions: { invoke } }}
      userId="user-1"
      hasAttempt
    />,
  );
  fireEvent.change(screen.getByLabelText("Sua dúvida"), {
    target: { value: "Explique o fundamento." },
  });
  fireEvent.click(
    screen.getByRole("button", { name: /Perguntar ao professor/ }),
  );
}

describe("Professor IA panel", () => {
  it("automatically requests an explanation for every alternative when opened from a question", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        ...approved,
        answer: {
          ...approved.answer,
          pedagogy: {
            alternatives: [
              {
                option: "A",
                analysis: "A alternativa A não corresponde ao fundamento.",
              },
              {
                option: "B",
                analysis: "A alternativa B corresponde ao fundamento.",
              },
            ],
          },
        },
      },
      error: null,
    });
    render(
      <TutorPanel
        question={question}
        authClient={{ functions: { invoke } }}
        userId="user-1"
        hasAttempt
        autoExplain
      />,
    );

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke.mock.calls[0][1].body).toMatchObject({
      questionId: 42,
      history: [],
    });
    expect(invoke.mock.calls[0][1].body.message).toContain("cada alternativa");
    expect(
      await screen.findByText("A alternativa A não corresponde ao fundamento."),
    ).toBeTruthy();
    expect(
      screen.getByText("A alternativa B corresponde ao fundamento."),
    ).toBeTruthy();
  });

  it("requires authentication before allowing a question", () => {
    render(
      <TutorPanel
        question={question}
        authClient={null}
        userId={null}
        hasAttempt
      />,
    );
    expect(screen.getByText(/Entre na sua conta/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Perguntar ao professor/ }),
    ).toBeDisabled();
  });

  it("requires a completed question attempt before enabling the tutor", () => {
    render(
      <TutorPanel
        question={question}
        authClient={{ functions: { invoke: vi.fn() } }}
        userId="user-1"
      />,
    );
    expect(screen.getByText(/Responda e confira esta questão/)).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Perguntar ao professor/ }),
    ).toBeDisabled();
  });

  it("invokes the authenticated tutor endpoint with question id and message", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: approved, error: null });
    submitQuestion(invoke);

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith("radar-ai-tutor", {
      body: { questionId: 42, message: "Explique o fundamento.", history: [] },
    });
    expect(
      await screen.findByText("A legalidade vincula a Administração."),
    ).toBeTruthy();
  });

  it("withholds the answer while the candidate is awaiting human review", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        ...pending,
        answer: { text: "Esta resposta não pode ser exibida." },
      },
      error: null,
    });
    submitQuestion(invoke);

    expect(await screen.findByText(pending.message)).toBeTruthy();
    expect(
      screen.queryByText("Esta resposta não pode ser exibida."),
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    ).toBeTruthy();
  });

  it("replaces the pending card with the approved answer instead of duplicating the conversation", async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({ data: approved, error: null });
    submitQuestion(invoke);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    );
    expect(await screen.findByText(approved.answer.text)).toBeTruthy();
    expect(screen.queryByText(pending.message)).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    ).toBeNull();
    expect(invoke).toHaveBeenCalledTimes(2);
    expect(invoke.mock.calls[1][1].body).toMatchObject({
      questionId: 42,
      message: "Explique o fundamento.",
    });
  });

  it("retires a pending card when review rejects the candidate", async () => {
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({
        data: {
          status: "rejected",
          error: "A revisão encontrou uma afirmação contradita.",
        },
        error: null,
      });
    submitQuestion(invoke);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    );
    expect(
      await screen.findByText(
        /A revisão encontrou uma afirmação contradita pela fonte/,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    ).toBeNull();
    expect(screen.queryByText(approved.answer.text)).toBeNull();
  });

  it("retires pending content when review requires a specialist or lacks evidence", async () => {
    for (const [status, expected] of [
      ["insufficient_evidence", /fontes disponíveis não foram suficientes/],
      ["specialist_review_required", /exige revisão especializada/],
    ]) {
      const invoke = vi
        .fn()
        .mockResolvedValueOnce({ data: pending, error: null })
        .mockResolvedValueOnce({ data: { status }, error: null });
      const view = render(
        <TutorPanel
          question={question}
          authClient={{ functions: { invoke } }}
          userId="user-1"
          hasAttempt
        />,
      );
      fireEvent.change(screen.getByLabelText("Sua dúvida"), {
        target: { value: "Explique o fundamento." },
      });
      fireEvent.click(
        screen.getByRole("button", { name: /Perguntar ao professor/ }),
      );
      fireEvent.click(
        await screen.findByRole("button", {
          name: /Verificar se a explicação foi aprovada/,
        }),
      );
      expect(await screen.findByText(expected)).toBeTruthy();
      expect(
        screen.queryByRole("button", {
          name: /Verificar se a explicação foi aprovada/,
        }),
      ).toBeNull();
      view.unmount();
    }
  });

  it("retires a pending card when the reviewed source snapshot has changed", async () => {
    const conflictResponse = {
      status: 409,
      clone: () => ({
        json: async () => ({
          status: "invalidated",
          error: "A fonte ou o conteúdo da questão mudou.",
        }),
      }),
    };
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: "Function returned non-2xx status code",
          context: conflictResponse,
        },
      });
    submitQuestion(invoke);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    );
    expect(
      await screen.findByText(
        /A fonte ou o conteúdo da questão mudou desde a revisão/,
      ),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    ).toBeNull();
  });

  it("retires pending content when published rights or provenance can no longer be confirmed", async () => {
    const unavailableResponse = {
      status: 409,
      clone: () => ({
        json: async () => ({
          error: "Questão sem licença ou revisão suficiente.",
        }),
      }),
    };
    const invoke = vi
      .fn()
      .mockResolvedValueOnce({ data: pending, error: null })
      .mockResolvedValueOnce({
        data: null,
        error: {
          message: "Function returned non-2xx status code",
          context: unavailableResponse,
        },
      });
    submitQuestion(invoke);

    fireEvent.click(
      await screen.findByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    );
    expect(
      await screen.findByText(/publicação, os direitos ou a proveniência/),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: /Verificar se a explicação foi aprovada/,
      }),
    ).toBeNull();
  });

  it("does not render an unvalidated response", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: { status: "blocked", error: "A resposta foi descartada." },
      error: null,
    });
    submitQuestion(invoke);
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "A resposta foi descartada.",
    );
  });

  it("clears the conversation when the authenticated user changes", async () => {
    const invoke = vi.fn().mockResolvedValue({ data: approved, error: null });
    const authClient = { functions: { invoke } };
    const view = render(
      <TutorPanel
        question={question}
        authClient={authClient}
        userId="user-1"
        hasAttempt
      />,
    );
    fireEvent.change(screen.getByLabelText("Sua dúvida"), {
      target: { value: "Explique o fundamento." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Perguntar ao professor/ }),
    );
    expect(await screen.findByText(approved.answer.text)).toBeTruthy();

    view.rerender(
      <TutorPanel
        question={question}
        authClient={authClient}
        userId="user-2"
        hasAttempt
      />,
    );
    await waitFor(() =>
      expect(screen.queryByText(approved.answer.text)).toBeNull(),
    );
  });

  it("ignores a delayed response after the student changes questions", async () => {
    let resolveRequest;
    const firstRequest = new Promise((resolve) => {
      resolveRequest = resolve;
    });
    const invoke = vi.fn().mockReturnValue(firstRequest);
    const authClient = { functions: { invoke } };
    const view = render(
      <TutorPanel
        question={question}
        authClient={authClient}
        userId="user-1"
        hasAttempt
      />,
    );
    fireEvent.change(screen.getByLabelText("Sua dúvida"), {
      target: { value: "Explique o fundamento." },
    });
    fireEvent.click(
      screen.getByRole("button", { name: /Perguntar ao professor/ }),
    );

    view.rerender(
      <TutorPanel
        question={{ ...question, databaseId: 43, prompt: "Outra questão." }}
        authClient={authClient}
        userId="user-1"
        hasAttempt
      />,
    );
    resolveRequest({ data: approved, error: null });
    await waitFor(() =>
      expect(screen.queryByText(approved.answer.text)).toBeNull(),
    );
    expect(screen.getByText("Outra questão.")).toBeTruthy();
  });
});
