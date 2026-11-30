import { describe, expect, it } from "vitest";
import { sourcePageImageName } from "./render-official-exam-pages.mjs";

describe("nomes das imagens originais de prova", () => {
  it("usa nomes estáveis com página preenchida por zeros", () => {
    expect(sourcePageImageName(1)).toBe("page-0001.jpg");
    expect(sourcePageImageName(42)).toBe("page-0042.jpg");
    expect(sourcePageImageName(300)).toBe("page-0300.jpg");
  });
  it("rejeita páginas inválidas e fora do limite", () => {
    for (const value of [0, -1, 1.5, 301, "x"]) expect(() => sourcePageImageName(value)).toThrow();
  });
});
