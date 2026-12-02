import React from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import RadarAiClaimReviewAdmin from "./RadarAiClaimReviewAdmin.jsx";

const candidate = {
  id: "55555555-5555-5555-5555-555555555555",
  question_id: 42,
  created_at: "2026-12-01T12:00:00Z",
  source_snapshot_sha256: "a".repeat(64),
  source_snapshot: {
    id: "question:42",
    title: "Prova FGV · Questão 42",
    url: "https://banca.example/prova.pdf",
    text: "A alternativa A está indicada como correta.",
  },
  answer: {
    text: "A alternativa A está indicada como correta.",
    claims: [{
      text: "A alternativa A está indicada como correta.",
      evidence: [{ sourceId: "question:42", quote: "A alternativa A está indicada como correta." }],
    }],
  },
};

describe("Radar AI claim review admin", () => {
  it("loads a candidate, registers a supported decision and refreshes the queue", async () => {
    const invoke = vi.fn()
      .mockResolvedValueOnce({ data: { candidates: [candidate], reviewEvents: [] }, error: null })
      .mockResolvedValueOnce({ data: { result: { status: "approved", reviewed_count: 1, claim_count: 1 } }, error: null })
      .mockResolvedValueOnce({ data: { candidates: [], reviewEvents: [] }, error: null });
    render(<RadarAiClaimReviewAdmin authClient={{ functions: { invoke } }} userId="admin-1" />);

    expect((await screen.findAllByText(candidate.answer.text)).length).toBeGreaterThan(0);
    expect(screen.getByRole("link", { name: /Abrir fonte original/ })).toHaveAttribute("href", candidate.source_snapshot.url);
    fireEvent.change(screen.getByLabelText("Decisão humana"), { target: { value: "supported" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar decisão" }));

    expect(await screen.findByText(/Estado da resposta: approved/)).toBeTruthy();
    await waitFor(() => expect(invoke).toHaveBeenCalledTimes(3));
    expect(invoke.mock.calls[1][1].body).toEqual({
      mode: "review_claim",
      candidateId: candidate.id,
      claimIndex: 0,
      decision: "supported",
      rationale: "",
    });
    expect(screen.queryAllByText(candidate.answer.text)).toHaveLength(0);
  });

  it("requires a meaningful rationale for negative or inconclusive decisions", async () => {
    const invoke = vi.fn().mockResolvedValueOnce({ data: { candidates: [candidate], reviewEvents: [] }, error: null });
    render(<RadarAiClaimReviewAdmin authClient={{ functions: { invoke } }} userId="admin-1" />);

    await screen.findAllByText(candidate.answer.text);
    fireEvent.change(screen.getByLabelText("Decisão humana"), { target: { value: "contradicted" } });
    fireEvent.change(screen.getByLabelText(/Justificativa/), { target: { value: "curta demais" } });
    fireEvent.click(screen.getByRole("button", { name: "Registrar decisão" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/ao menos 20 caracteres/);
    expect(invoke).toHaveBeenCalledTimes(1);
  });

  it("never renders an unsafe non-HTTPS source as a clickable link", async () => {
    const unsafeCandidate = {
      ...candidate,
      source_snapshot: { ...candidate.source_snapshot, url: "javascript:alert(document.domain)" },
    };
    const invoke = vi.fn().mockResolvedValueOnce({ data: { candidates: [unsafeCandidate], reviewEvents: [] }, error: null });
    render(<RadarAiClaimReviewAdmin authClient={{ functions: { invoke } }} userId="admin-1" />);

    expect((await screen.findAllByText(unsafeCandidate.answer.text)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: /Abrir fonte original/ })).toBeNull();
    expect(screen.getByText(/sem URL HTTPS válida/)).toBeTruthy();
  });

  it("hides the previous administrator's queue when the identity changes", async () => {
    const invokeAdmin1 = vi.fn().mockResolvedValueOnce({ data: { candidates: [candidate], reviewEvents: [] }, error: null });
    const invokeAdmin2 = vi.fn().mockResolvedValueOnce({ data: { candidates: [], reviewEvents: [] }, error: null });
    const view = render(<RadarAiClaimReviewAdmin authClient={{ functions: { invoke: invokeAdmin1 } }} userId="admin-1" />);
    expect((await screen.findAllByText(candidate.answer.text)).length).toBeGreaterThan(0);

    view.rerender(<RadarAiClaimReviewAdmin authClient={{ functions: { invoke: invokeAdmin2 } }} userId="admin-2" />);
    await waitFor(() => expect(screen.queryAllByText(candidate.answer.text)).toHaveLength(0));
  });
});
