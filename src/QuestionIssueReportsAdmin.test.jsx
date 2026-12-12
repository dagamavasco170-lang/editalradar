import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import QuestionIssueReportsAdmin from "./QuestionIssueReportsAdmin.jsx";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const createAuthClient = (sourceUrl) => {
  const row = {
    id: 12,
    question_id: 34,
    issue_type: "incorrect_answer",
    description: "Conferir a referência da questão.",
    created_at: "2026-12-12T08:00:00.000Z",
    study_questions: {
      discipline: "Direito Administrativo",
      topic: "Atos administrativos",
      board: "Cebraspe",
      exam_name: "Concurso de teste",
      exam_year: 2026,
      prompt: "Enunciado de teste",
      source_url: sourceUrl,
    },
  };
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    order: vi.fn(() => query),
    limit: vi.fn().mockResolvedValue({ data: [row], error: null }),
  };
  return { from: vi.fn(() => query) };
};

describe("QuestionIssueReportsAdmin", () => {
  it("keeps a trusted official source link available", async () => {
    const authClient = createAuthClient(
      "https://www.gov.br/concursos/edital.pdf",
    );
    render(
      <QuestionIssueReportsAdmin authClient={authClient} userId="admin-1" />,
    );

    const link = await screen.findByRole("link", {
      name: /consultar fonte da questão/i,
    });
    expect(link.getAttribute("href")).toBe(
      "https://www.gov.br/concursos/edital.pdf",
    );
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["HTTP", "http://www.gov.br/concursos"],
    ["domínio parecido", "https://www.gov.br.evil.example/concursos"],
    ["credenciais", "https://usuario:senha@www.gov.br/concursos"],
    ["URL inválida", "not-a-url"],
  ])(
    "does not render a link for an untrusted %s source",
    async (_label, sourceUrl) => {
      const authClient = createAuthClient(sourceUrl);
      render(
        <QuestionIssueReportsAdmin authClient={authClient} userId="admin-1" />,
      );

      expect(await screen.findByText("Enunciado de teste")).toBeTruthy();
      expect(
        screen.queryByRole("link", {
          name: /consultar fonte da questão/i,
        }),
      ).toBeNull();
    },
  );

  it("does not render a source link when the source is missing", async () => {
    const authClient = createAuthClient(null);
    render(
      <QuestionIssueReportsAdmin authClient={authClient} userId="admin-1" />,
    );

    expect(await screen.findByText("Enunciado de teste")).toBeTruthy();
    expect(
      screen.queryByRole("link", {
        name: /consultar fonte da questão/i,
      }),
    ).toBeNull();
  });
});
