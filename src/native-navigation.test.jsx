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
    const navigationMessages = () =>
      postMessage.mock.calls
        .map(([rawMessage]) => JSON.parse(rawMessage))
        .filter((message) => message.action === "navigation_state");

    expect(navigationMessages()[0]).toMatchObject({
      page: "concursos",
      dashboard: {
        catalogCount: expect.any(Number),
        favoriteCount: expect.any(Number),
        completedTasks: expect.any(Number),
        totalTasks: expect.any(Number),
        milestones: expect.any(Array),
      },
    });

    fireEvent.click(screen.getByRole("button", { name: "Início" }));
    expect(navigationMessages().at(-1)).toMatchObject({
      page: "inicio",
      dashboard: {
        catalogCount: expect.any(Number),
        favoriteCount: expect.any(Number),
        completedTasks: expect.any(Number),
        totalTasks: expect.any(Number),
        milestones: expect.any(Array),
      },
    });

    delete window.EditalRadarNative;
  });
});
