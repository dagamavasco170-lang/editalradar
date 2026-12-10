import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import PanelErrorBoundary from "./PanelErrorBoundary.jsx";

let shouldThrow = true;
function Flaky() {
  if (shouldThrow) throw new Error("falha simulada");
  return <p>conteúdo do painel</p>;
}

describe("PanelErrorBoundary", () => {
  afterEach(() => {
    cleanup();
    shouldThrow = true;
    vi.restoreAllMocks();
  });

  it("isola a falha do painel e mantém o restante da página", () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <div>
        <p>restante da página</p>
        <PanelErrorBoundary label="o simulado">
          <Flaky />
        </PanelErrorBoundary>
      </div>,
    );
    expect(screen.getByText("restante da página")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain(
      "Não foi possível carregar o simulado.",
    );
    expect(
      errorSpy.mock.calls.some((call) =>
        String(call[0]).includes("Erro no painel o simulado"),
      ),
    ).toBe(true);
  });

  it("permite tentar novamente e volta a exibir o conteúdo quando o erro some", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
      <PanelErrorBoundary label="o tutor">
        <Flaky />
      </PanelErrorBoundary>,
    );
    expect(screen.getByRole("alert")).toBeTruthy();
    shouldThrow = false;
    fireEvent.click(screen.getByRole("button", { name: "Tentar novamente" }));
    expect(screen.getByText("conteúdo do painel")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("não interfere quando não há erro", () => {
    shouldThrow = false;
    render(
      <PanelErrorBoundary label="x">
        <Flaky />
      </PanelErrorBoundary>,
    );
    expect(screen.getByText("conteúdo do painel")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
