import { describe, expect, it } from "vitest";
import { objectPath, sha256 } from "./backfill-official-exam-page-images.mjs";
describe("backfill oficial de imagens", () => {
  it("gera caminhos estáveis para hash e página", () => {
    expect(objectPath("a".repeat(64), 2)).toBe("a".repeat(64) + "/page-0002.jpg");
  });
  it("rejeita hash e página inválidos", () => {
    expect(() => objectPath("bad", 1)).toThrow();
    expect(() => objectPath("a".repeat(64), 0)).toThrow();
    expect(() => objectPath("a".repeat(64), 121)).toThrow();
  });
  it("hash sha256 é determinístico", () => {
    expect(sha256(Buffer.from("pdf"))).toBe(sha256(Buffer.from("pdf")));
  });
});
