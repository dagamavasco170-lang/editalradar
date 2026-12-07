import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import VideoLessonsPanel from "./VideoLessonsPanel.jsx";

describe("VideoLessonsPanel", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it("loads the YouTube player only after the student selects a lesson", () => {
    const { container } = render(<VideoLessonsPanel userId="student-1" />);

    expect(container.querySelector("iframe")).toBeNull();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Assistir Classes de palavras para concursos",
      }),
    );

    const player = screen.getByTitle(
      "Videoaula: Classes de palavras para concursos",
    );
    expect(player.getAttribute("src")).toContain(
      "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
    );
  });

  it("filters lessons by subject and search term", () => {
    render(<VideoLessonsPanel userId="student-2" />);

    fireEvent.change(screen.getByLabelText("Disciplina"), {
      target: { value: "Direito Constitucional" },
    });

    expect(
      screen.getByRole("heading", { name: "Controle de constitucionalidade" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("heading", {
        name: "Classes de palavras para concursos",
      }),
    ).toBeNull();

    fireEvent.change(screen.getByLabelText("Buscar assunto ou aula"), {
      target: { value: "inexistente" },
    });

    expect(
      screen.getByText(/Nenhuma aula encontrada para esse filtro/),
    ).toBeTruthy();
  });

  it(
    "offers resume without loading the player until the student clicks",
    () => {
      window.localStorage.setItem(
        "er-video-lessons:student-4:v1",
        JSON.stringify({
          watched: [],
          lastVideoId: "portugues-ortografia",
        }),
      );

      const { container } = render(<VideoLessonsPanel userId="student-4" />);

      expect(container.querySelector("iframe")).toBeNull();
      fireEvent.click(
        screen.getByRole("button", {
          name: /Continuar última aula: Ortografia e acentuação para concursos/,
        }),
      );
      expect(
        screen.getByTitle("Videoaula: Ortografia e acentuação para concursos"),
      ).toBeTruthy();
    },
  );

  it("stores completion progress for the signed-in account", () => {
    render(<VideoLessonsPanel userId="student-3" />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Assistir Classes de palavras para concursos",
      }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Marcar como concluída" }),
    );

    expect(screen.getByText("1 de 6 concluídas")).toBeTruthy();
    expect(
      window.localStorage.getItem("er-video-lessons:student-3:v1"),
    ).toContain("portugues-classes-palavras");
  });
});
