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

describe("Professor IA panel", () => {
  it("requires authentication before allowing a question", () => {
    render(<TutorPanel question={question} authClient={null} userId={null} hasAttempt />);
    expect(screen.getByText(/Entre na sua conta/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Perguntar ao professor/ })).toBeDisabled();
  });

  it("requires a completed question attempt before enabling the tutor", () => {
    render(<TutorPanel question={question} authClient={{ functions: { invoke: vi.fn() } }} userId="user-1" />);
    expect(screen.getByText(/Responda e confira esta questão/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Perguntar ao professor/ })).toBeDisabled();
  });

  it("invokes the authenticated tutor endpoint with question id and message", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        status: "approved",
        answer: { text: "A legalidade vincula a Administração." },
        source: { title: "Prova de teste", url: "https://example.com/prova.pdf" },
      },
      error: null,
    });
    const authClient = { functions: { invoke } };
    render(<TutorPanel question={question} authClient={authClient} userId="user-1" hasAttempt />);
    fireEvent.change(screen.getByLabelText("Sua dúvida"), { target: { value: "Explique o fundamento." } });
    fireEvent.click(screen.getByRole("button", { name: /Perguntar ao professor/ }));

    await waitFor(() => expect(invoke).toHaveBeenCalledOnce());
    expect(invoke).toHaveBeenCalledWith("radar-ai-tutor", {
      body: { questionId: 42, message: "Explique o fundamento.", history: [] },
    });
    expect(await screen.findByText("A legalidade vincula a Administração.")).toBeTruthy();
  });


  it("withholds the answer while the candidate is awaiting human review", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: {
        status: "pending-human-review",
        message: "Sua explicação está aguardando revisão humana.",
        answer: { text: "Esta resposta não pode ser exibida." },
      },
      error: null,
    });
    render(<TutorPanel question={question} authClient={{ functions: { invoke } }} userId="user-1" hasAttempt />);
    fireEvent.change(screen.getByLabelText("Sua dúvida"), { target: { value: "Explique." } });
    fireEvent.click(screen.getByRole("button", { name: /Perguntar ao professor/ }));
    expect(await screen.findByText("Sua explicação está aguardando revisão humana.")).toBeTruthy();
    expect(screen.queryByText("Esta resposta não pode ser exibida.")).toBeNull();
    expect(screen.getByRole("button", { name: /Verificar se a explicação foi aprovada/ })).toBeTruthy();
  });

  it("does not render an unvalidated response", async () => {
    const invoke = vi.fn().mockResolvedValue({
      data: { status: "blocked", error: "A resposta foi descartada." },
      error: null,
    });
    render(<TutorPanel question={question} authClient={{ functions: { invoke } }} userId="user-1" hasAttempt />);
    fireEvent.change(screen.getByLabelText("Sua dúvida"), { target: { value: "Explique." } });
    fireEvent.click(screen.getByRole("button", { name: /Perguntar ao professor/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent("A resposta foi descartada.");
  });
});
