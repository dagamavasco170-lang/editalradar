import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import StudyArea from "./StudyArea.jsx";
import { questionFilterPresetsStorageKey } from "./lib/question-filter-presets.js";
import { questionProgressStorageKey } from "./lib/question-bank.js";

function renderStudyArea({ userId = null, authClient = null } = {}) {
  return render(
    <StudyArea
      selected={null}
      tasks={[]}
      progress={0}
      onToggleTask={vi.fn()}
      onBackDetails={vi.fn()}
      onClearFocus={vi.fn()}
      userId={userId}
      authClient={authClient}
    />,
  );
}

describe("navegação por teclado das abas da Área de Estudos", () => {
  it("move o foco e a seleção com as setas, incluindo retorno circular", () => {
    renderStudyArea();

    const overview = screen.getByRole("tab", { name: "Visão geral" });
    const plan = screen.getByRole("tab", { name: "Plano de estudos" });
    const focus = screen.getByRole("tab", { name: "Foco" });

    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(overview).toHaveAttribute("tabindex", "0");
    expect(plan).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(overview, { key: "ArrowRight" });

    expect(plan).toHaveAttribute("aria-selected", "true");
    expect(plan).toHaveAttribute("tabindex", "0");
    expect(overview).toHaveAttribute("tabindex", "-1");
    expect(document.activeElement).toBe(plan);

    fireEvent.keyDown(plan, { key: "ArrowLeft" });

    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(overview);

    fireEvent.keyDown(overview, { key: "ArrowLeft" });

    expect(focus).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(focus);

    fireEvent.keyDown(focus, { key: "ArrowRight" });

    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(document.activeElement).toBe(overview);
  });

  it("leva o foco ao primeiro e ao último separador com Home e End", () => {
    renderStudyArea();

    const overview = screen.getByRole("tab", { name: "Visão geral" });
    const focus = screen.getByRole("tab", { name: "Foco" });

    fireEvent.keyDown(overview, { key: "End" });

    expect(focus).toHaveAttribute("aria-selected", "true");
    expect(focus).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(focus);

    fireEvent.keyDown(focus, { key: "Home" });

    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(overview).toHaveAttribute("tabindex", "0");
    expect(document.activeElement).toBe(overview);
  });

  it("não altera a aba ativa para teclas fora do padrão de navegação", () => {
    renderStudyArea();

    const overview = screen.getByRole("tab", { name: "Visão geral" });
    const plan = screen.getByRole("tab", { name: "Plano de estudos" });
    overview.focus();
    expect(document.activeElement).toBe(overview);

    fireEvent.keyDown(overview, { key: "Enter" });

    expect(overview).toHaveAttribute("aria-selected", "true");
    expect(plan).toHaveAttribute("aria-selected", "false");
    expect(document.activeElement).toBe(overview);
  });

  it("salva, reaplica e remove filtros do banco de questões", async () => {
    renderStudyArea();

    fireEvent.click(screen.getByRole("tab", { name: "Questões" }));
    fireEvent.change(screen.getByLabelText("Filtrar questões por disciplina"), {
      target: { value: "Direito Constitucional" },
    });
    fireEvent.change(
      screen.getByLabelText("Filtrar questões por estilo de banca"),
      {
        target: { value: "FGV" },
      },
    );
    fireEvent.change(screen.getByLabelText("Nome do filtro salvo"), {
      target: { value: "Constitucional · FGV" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar filtros" }));

    const applyButton = screen.getByRole("button", {
      name: "Aplicar filtro Constitucional · FGV",
    });
    expect(applyButton).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Filtrar questões por disciplina"), {
      target: { value: "Língua Portuguesa" },
    });
    fireEvent.click(applyButton);

    expect(
      screen.getByLabelText("Filtrar questões por disciplina"),
    ).toHaveValue("Direito Constitucional");
    expect(
      screen.getByLabelText("Filtrar questões por estilo de banca"),
    ).toHaveValue("FGV");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Excluir filtro Constitucional · FGV",
      }),
    );
    expect(
      screen.queryByRole("button", {
        name: "Aplicar filtro Constitucional · FGV",
      }),
    ).not.toBeInTheDocument();

    const stored = JSON.parse(
      localStorage.getItem(questionFilterPresetsStorageKey(null)),
    );
    expect(stored).toEqual([]);
  });
  it("limpa filtros personalizados mesmo quando a seleção ainda tem questões", () => {
    renderStudyArea();

    fireEvent.click(screen.getByRole("tab", { name: "Questões" }));
    fireEvent.change(screen.getByLabelText("Filtrar questões por disciplina"), {
      target: { value: "Língua Portuguesa" },
    });
    fireEvent.change(
      screen.getByLabelText("Filtrar questões por estilo de banca"),
      {
        target: { value: "FGV" },
      },
    );
    fireEvent.change(screen.getByLabelText("Ordenar questões"), {
      target: { value: "recent" },
    });

    expect(document.querySelector(".question-card h3")).toHaveTextContent(
      "Assinale a frase com concordância adequada.",
    );
    expect(
      screen.getByRole("button", { name: "Limpar filtros" }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Limpar filtros" }));

    expect(
      screen.getByLabelText("Filtrar questões por disciplina"),
    ).toHaveValue("Todas");
    expect(
      screen.getByLabelText("Filtrar questões por estilo de banca"),
    ).toHaveValue("Todas");
    expect(screen.getByLabelText("Ordenar questões")).toHaveValue("original");
    expect(
      screen.queryByRole("button", { name: "Limpar filtros" }),
    ).not.toBeInTheDocument();
    expect(document.querySelector(".question-card h3")).toBeInTheDocument();
  });

  it("salva anotação no progresso local", async () => {
    renderStudyArea();

    fireEvent.click(screen.getByRole("tab", { name: "Questões" }));
    const originalQuestionText =
      document.querySelector(".question-card h3")?.textContent;
    expect(originalQuestionText).toBeTruthy();
    const noteField = screen.getByRole("textbox", { name: "Anotação pessoal" });
    fireEvent.change(noteField, {
      target: { value: "Rever a regra antes do próximo simulado." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar anotação" }));

    await waitFor(() => {
      const progress = JSON.parse(
        localStorage.getItem(questionProgressStorageKey(null)),
      );
      expect(progress.notes).toEqual([
        expect.objectContaining({
          questionId: expect.any(String),
          text: "Rever a regra antes do próximo simulado.",
          updatedAt: expect.any(String),
        }),
      ]);
    });
    expect(noteField).toHaveValue("Rever a regra antes do próximo simulado.");
    expect(document.querySelector(".question-card h3")?.textContent).toBe(
      originalQuestionText,
    );
    expect(
      screen.getByText("Anotação salva neste dispositivo."),
    ).toBeInTheDocument();
  });

  it("remove anotação sem ressuscitar versão antiga na mesclagem", async () => {
    renderStudyArea();

    fireEvent.click(screen.getByRole("tab", { name: "Questões" }));
    const noteField = screen.getByRole("textbox", { name: "Anotação pessoal" });
    fireEvent.change(noteField, {
      target: { value: "Revisar este conceito." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar anotação" }));
    fireEvent.click(
      await screen.findByRole("button", { name: "Limpar anotação" }),
    );

    await waitFor(() => {
      const progress = JSON.parse(
        localStorage.getItem(questionProgressStorageKey(null)),
      );
      expect(progress.notes).toEqual([
        expect.objectContaining({
          questionId: expect.any(String),
          text: "",
          updatedAt: expect.any(String),
        }),
      ]);
    });
    expect(noteField).toHaveValue("");
    expect(
      screen.getByText("Anotação removida deste dispositivo."),
    ).toBeInTheDocument();
  });
  it("retoma a última questão respondida pelo resumo dos estudos", async () => {
    renderStudyArea();

    fireEvent.click(screen.getByRole("tab", { name: "Questões" }));
    const firstPrompt =
      document.querySelector(".question-card h3")?.textContent;
    const firstOptions = Array.from(
      document.querySelectorAll(".question-options .option"),
    ).map((option) => option.textContent);
    expect(firstPrompt).toBeTruthy();
    expect(firstOptions.length).toBeGreaterThan(1);

    fireEvent.click(screen.getByRole("button", { name: "Certo" }));
    fireEvent.click(screen.getByRole("button", { name: "Conferir resposta" }));

    await waitFor(() => {
      const progress = JSON.parse(
        localStorage.getItem(questionProgressStorageKey(null)),
      );
      expect(progress.lastQuestion).toEqual({
        questionId: expect.any(String),
        updatedAt: expect.any(String),
      });
      expect(progress.attempts).toHaveLength(1);
    });

    fireEvent.click(screen.getByRole("button", { name: "Próxima questão" }));
    expect(document.querySelector(".question-card h3")?.textContent).not.toBe(
      firstPrompt,
    );

    fireEvent.click(screen.getByRole("tab", { name: "Visão geral" }));
    fireEvent.click(screen.getByRole("button", { name: "Retomar questão" }));

    expect(screen.getByRole("tab", { name: "Questões" })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(document.querySelector(".question-card h3")?.textContent).toBe(
      firstPrompt,
    );
    expect(
      Array.from(document.querySelectorAll(".question-options .option")).map(
        (option) => option.textContent,
      ),
    ).toEqual(firstOptions);
  });

  it("registra questão respondida no Android para retomada", async () => {
    renderStudyArea({ userId: "user-1" });

    const event = new CustomEvent("editalradar:native-study-progress", {
      detail: {
        questionId: 42,
        selectedOptionId: "a",
        correct: true,
        attemptId: "00000000-0000-4000-8000-000000000001",
        origin: "licensed",
      },
    });
    window.dispatchEvent(event);

    expect(event.detail.acknowledged).toBe(true);
    await waitFor(() => {
      const progress = JSON.parse(
        localStorage.getItem(questionProgressStorageKey("user-1")),
      );
      expect(progress.lastQuestion).toEqual({
        questionId: "licensed-42",
        updatedAt: expect.any(String),
      });
    });
  });
  it("opens the native Compose focus timer and returns to the study overview", () => {
    const previousBridge = Object.getOwnPropertyDescriptor(
      window,
      "EditalRadarNative",
    );
    const postMessage = vi.fn();
    Object.defineProperty(window, "EditalRadarNative", {
      configurable: true,
      value: { postMessage },
    });

    try {
      renderStudyArea({ userId: "focus-student" });
      fireEvent.click(screen.getByRole("tab", { name: "Foco" }));

      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(JSON.parse(postMessage.mock.calls[0][0])).toEqual({
        userId: "focus-student",
        action: "open_native_study_focus",
      });
      expect(
        screen.getByText(
          "O cronômetro de foco está sendo aberto na tela nativa…",
        ),
      ).toBeInTheDocument();

      fireEvent(
        window,
        new CustomEvent("editalradar-native-study-focus-closed"),
      );

      expect(screen.getByRole("tab", { name: "Visão geral" })).toHaveAttribute(
        "aria-selected",
        "true",
      );
    } finally {
      if (previousBridge) {
        Object.defineProperty(window, "EditalRadarNative", previousBridge);
      } else {
        delete window.EditalRadarNative;
      }
    }
  });
});
