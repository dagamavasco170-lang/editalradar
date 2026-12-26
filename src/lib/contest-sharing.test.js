import { describe, expect, it, vi } from "vitest";
import {
  buildContestSharePayload,
  shareContestPayload,
} from "./contest-sharing.js";

const pageLocation = {
  origin: "https://dagamavasco170-lang.github.io",
  pathname: "/editalradar/",
  search: "?session=must-not-be-shared",
};

const contest = {
  id: "pc/al 2026",
  cargo: "Delegado",
  orgao: "Polícia Civil",
  status: "Inscrições abertas",
  sourceUrl: "https://www.gov.br/pcal/edital",
  inscricaoUrl: "https://conhecimento.fgv.br/concursos/pcal26",
  salarySourceUrl: "https://attacker.example/fonte-falsa",
};

describe("compartilhamento de fichas de concursos", () => {
  it("gera link profundo codificado sem parâmetros da sessão", () => {
    const payload = buildContestSharePayload(contest, pageLocation);

    expect(payload).toMatchObject({
      title: "Delegado — Polícia Civil",
      url: "https://dagamavasco170-lang.github.io/editalradar/#concurso/pc%2Fal%202026?origem=concursos",
    });
    expect(payload.url).not.toContain("session=");
  });

  it("preserva espaços internos do identificador ao criar o link", () => {
    const payload = buildContestSharePayload(
      { ...contest, id: "pc/al  2026" },
      pageLocation,
    );

    expect(payload.url).toContain(
      "#concurso/pc%2Fal%20%202026?origem=concursos",
    );
  });

  it("inclui aviso preliminar e somente fontes oficiais HTTPS", () => {
    const payload = buildContestSharePayload(
      {
        ...contest,
        status: "Concurso listado · verificar edital e cronograma",
      },
      pageLocation,
    );

    expect(payload.text).toContain(
      "Registro preliminar: confirme as informações na fonte oficial.",
    );
    expect(payload.text).toContain("https://www.gov.br/pcal/edital");
    expect(payload.text).toContain(
      "https://conhecimento.fgv.br/concursos/pcal26",
    );
    expect(payload.text).not.toContain("attacker.example");
  });

  it("usa a folha nativa de compartilhamento quando disponível", async () => {
    const payload = buildContestSharePayload(contest, pageLocation);
    const share = vi.fn().mockResolvedValue(undefined);
    const writeText = vi.fn();

    await expect(
      shareContestPayload(payload, { share, writeText }),
    ).resolves.toBe("shared");
    expect(share).toHaveBeenCalledWith({
      title: "Delegado — Polícia Civil",
      text: expect.stringContaining("Situação: Inscrições abertas"),
      url: payload.url,
    });
    expect(writeText).not.toHaveBeenCalled();
  });

  it("copia o conteúdo completo quando a API de compartilhar não existe", async () => {
    const payload = buildContestSharePayload(contest, pageLocation);
    const writeText = vi.fn().mockResolvedValue(undefined);

    await expect(shareContestPayload(payload, { writeText })).resolves.toBe(
      "copied",
    );
    expect(writeText).toHaveBeenCalledWith(
      expect.stringContaining(payload.url),
    );
    expect(writeText.mock.calls[0][0]).toContain(
      "https://www.gov.br/pcal/edital",
    );
  });

  it("não copia quando o estudante cancela o compartilhamento", async () => {
    const payload = buildContestSharePayload(contest, pageLocation);
    const share = vi
      .fn()
      .mockRejectedValue(
        Object.assign(new Error("cancelled"), { name: "AbortError" }),
      );
    const writeText = vi.fn();

    await expect(
      shareContestPayload(payload, { share, writeText }),
    ).resolves.toBe("cancelled");
    expect(writeText).not.toHaveBeenCalled();
  });

  it("recusa links não seguros e fichas sem identificador", () => {
    expect(
      buildContestSharePayload(contest, {
        ...pageLocation,
        origin: "http://example.com",
      }),
    ).toBeNull();
    expect(
      buildContestSharePayload({ ...contest, id: " " }, pageLocation),
    ).toBeNull();
  });

  it("retorna indisponível quando o navegador não oferece recursos", async () => {
    const payload = buildContestSharePayload(contest, pageLocation);
    await expect(shareContestPayload(payload)).resolves.toBe("unavailable");
  });
});
