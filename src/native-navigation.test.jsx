import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import App from "./App.jsx";

describe("Android native Compose navigation bridge", () => {
  it("synchronizes the native shell with the current app route", () => {
    localStorage.clear();
    const postMessage = vi.fn();
    Object.defineProperty(window, "EditalRadarNative", {
      configurable: true,
      value: { postMessage },
    });

    render(<App authClient={null} authConfigured={false} />);

    expect(document.querySelector(".app-shell")).toHaveAttribute(
      "data-native-shell",
      "true",
    );
    expect(postMessage).toHaveBeenCalledWith(
      JSON.stringify({
        page: "concursos",
        action: "navigation_state",
      }),
    );

    fireEvent.click(screen.getByRole("button", { name: "Início" }));
    expect(postMessage).toHaveBeenLastCalledWith(
      JSON.stringify({
        page: "inicio",
        action: "navigation_state",
      }),
    );

    delete window.EditalRadarNative;
  });
});
