import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StudyArea from "./StudyArea.jsx";

describe("weekly plan progress", () => {
  it("updates after a study session is completed", () => {
    render(
      <StudyArea
        selected={null}
        tasks={[]}
        progress={0}
        onToggleTask={vi.fn()}
        onBackDetails={vi.fn()}
        onClearFocus={vi.fn()}
        userId={null}
        authClient={null}
      />,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Plano de estudos" }));

    const progress = screen.getByRole("progressbar", {
      name: "Minutos do plano semanal concluídos",
    });
    expect(progress).toHaveAttribute("aria-valuenow", "0");

    const session = document.querySelector(".study-session input");
    expect(session).not.toBeNull();
    fireEvent.click(session);

    expect(Number(progress.getAttribute("aria-valuenow"))).toBeGreaterThan(0);
  });
});
