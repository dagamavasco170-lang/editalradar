import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import VideoLessonsPanel from "./VideoLessonsPanel.jsx";
import { videoLessons } from "./lib/video-lessons.js";

const GRAN_LOGICAL_DIAGRAMS_TITLE =
  "Concurso Polícia Federal: Gabaritando Raciocínio Lógico | " +
  "Diagramas Lógicos";
const PF_ADMIN_LOGIC_TITLE =
  "Concurso PF Administrativo: O que estudar em Raciocínio Lógico?";
const ALEGO_SECURITY_TITLE =
  "Concurso ALEGO: TI | Gestão de Segurança da Informação na Prática";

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

  it(
    "lets visitors play the published Focus lesson from the local fallback",
    () => {
      const lesson = videoLessons.find(
        (item) => item.id === "administrativo-principios-2026",
      );
      expect(lesson).toBeTruthy();

      render(<VideoLessonsPanel userId={null} />);
      fireEvent.click(
        screen.getByRole("button", { name: "Assistir " + lesson.title }),
      );

      expect(screen.getByTitle("Videoaula: " + lesson.title)).toHaveAttribute(
        "src",
        expect.stringContaining(
          "https://www.youtube-nocookie.com/embed/9-W-v3V0Iz8",
        ),
      );
    },
  );

  it("lets visitors play the verified Gran logical-diagrams lesson", () => {
    render(<VideoLessonsPanel userId={null} />);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Assistir " + GRAN_LOGICAL_DIAGRAMS_TITLE,
      }),
    );

    expect(
      screen.getByTitle(
        "Videoaula: " + GRAN_LOGICAL_DIAGRAMS_TITLE,
      ),
    ).toHaveAttribute(
      "src",
      expect.stringContaining(
        "https://www.youtube-nocookie.com/embed/ZV-9m2jVP5M",
      ),
    );
  });

  it(
    "finds PF administrative logic and ALEGO information-security lessons",
    () => {
      render(<VideoLessonsPanel userId={null} />);

      fireEvent.change(screen.getByLabelText("Buscar assunto ou aula"), {
        target: { value: "análise combinatória" },
      });
      expect(
        screen.getByRole("button", {
          name: "Assistir " + PF_ADMIN_LOGIC_TITLE,
        }),
      ).toBeTruthy();

      fireEvent.change(screen.getByLabelText("Buscar assunto ou aula"), {
        target: { value: "gestão de segurança da informação" },
      });
      expect(
        screen.getByRole("button", {
          name: "Assistir " + ALEGO_SECURITY_TITLE,
        }),
      ).toBeTruthy();
    },
  );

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

    expect(
      screen.getByText(/1 de 11 aulas no catálogo concluídas/),
    ).toBeTruthy();
    expect(
      window.localStorage.getItem("er-video-lessons:student-3:v1"),
    ).toContain("portugues-classes-palavras");
  });
});
