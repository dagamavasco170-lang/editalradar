import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import QuestionIssueReportForm from "./QuestionIssueReportForm.jsx";

afterEach(() => cleanup());

const question = { databaseId: 42 };

describe("QuestionIssueReportForm", () => {
  it("does not render for local-only questions without a database identity", () => {
    const { container } = render(<QuestionIssueReportForm question={{ id: "local-1" }} />);
    expect(container.firstChild).toBeNull();
  });

  it("submits an authenticated report with the question identity", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const authClient = { from: vi.fn(() => ({ insert })) };
    render(<QuestionIssueReportForm authClient={authClient} userId="user-1" question={question} />);

    fireEvent.click(screen.getByRole("button", { name: /sinalizar problema/i }));
    fireEvent.change(screen.getByLabelText(/descreva o que precisa/i), { target: { value: "O gabarito publicado não corresponde ao PDF oficial." } });
    fireEvent.click(screen.getByRole("button", { name: /enviar sinalização/i }));

    await waitFor(() => expect(insert).toHaveBeenCalledWith({
      question_id: 42,
      reported_by: "user-1",
      issue_type: "incorrect_answer",
      description: "O gabarito publicado não corresponde ao PDF oficial."
    }));
    expect(await screen.findByText(/obrigado por ajudar/i)).toBeTruthy();
  });

  it("resets submission state when the learner navigates to another persisted question", async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    const authClient = { from: vi.fn(() => ({ insert })) };
    const { rerender } = render(<QuestionIssueReportForm key="42" authClient={authClient} userId="user-1" question={question} />);
    fireEvent.click(screen.getByRole("button", { name: /sinalizar problema/i }));
    fireEvent.change(screen.getByLabelText(/descreva o que precisa/i), { target: { value: "O gabarito publicado não corresponde ao PDF oficial." } });
    fireEvent.click(screen.getByRole("button", { name: /enviar sinalização/i }));
    await screen.findByText(/obrigado por ajudar/i);

    rerender(<QuestionIssueReportForm key="43" authClient={authClient} userId="user-1" question={{ databaseId: 43 }} />);
    fireEvent.click(screen.getByRole("button", { name: /sinalizar problema/i }));
    expect(screen.getByRole("button", { name: /enviar sinalização/i })).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/descreva o que precisa/i), { target: { value: "O enunciado precisa ser conferido na fonte oficial." } });
    expect(screen.getByRole("button", { name: /enviar sinalização/i })).toBeEnabled();
  });

  it("explains duplicate pending reports without creating a second record", async () => {
    const insert = vi.fn().mockResolvedValue({ error: { code: "23505" } });
    const authClient = { from: vi.fn(() => ({ insert })) };
    render(<QuestionIssueReportForm authClient={authClient} userId="user-1" question={question} />);

    fireEvent.click(screen.getByRole("button", { name: /sinalizar problema/i }));
    fireEvent.change(screen.getByLabelText(/descreva o que precisa/i), { target: { value: "O enunciado apresenta um erro de digitação." } });
    fireEvent.click(screen.getByRole("button", { name: /enviar sinalização/i }));

    expect(await screen.findByText(/já enviou este tipo/i)).toBeTruthy();
    expect(insert).toHaveBeenCalledTimes(1);
  });
});
