import { describe, expect, it } from "vitest";
import {
  createFocusTimerDeadline,
  getFocusTimerRemainingSeconds,
} from "./focus-timer.js";

describe("cronômetro de foco", () => {
  it("cria um prazo absoluto a partir do tempo restante", () => {
    expect(createFocusTimerDeadline(25 * 60, 1_000)).toBe(1_501_000);
  });

  it("arredonda para cima enquanto ainda resta uma fração de segundo", () => {
    expect(getFocusTimerRemainingSeconds(11_500, 10_001)).toBe(2);
    expect(getFocusTimerRemainingSeconds(11_500, 10_500)).toBe(1);
  });

  it("considera o tempo decorrido mesmo após longos intervalos sem atualizações", () => {
    const deadline = createFocusTimerDeadline(60, 5_000);
    expect(getFocusTimerRemainingSeconds(deadline, 35_000)).toBe(30);
    expect(getFocusTimerRemainingSeconds(deadline, 65_000)).toBe(0);
  });

  it("não retorna tempo negativo nem propaga valores inválidos", () => {
    expect(createFocusTimerDeadline(-5, 1_000)).toBe(1_000);
    expect(createFocusTimerDeadline(Number.NaN, 1_000)).toBe(1_000);
    expect(getFocusTimerRemainingSeconds(1_000, 2_000)).toBe(0);
    expect(getFocusTimerRemainingSeconds(Number.NaN, 0)).toBe(0);
  });
});
