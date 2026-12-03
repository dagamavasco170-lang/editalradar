import { describe, expect, it, vi } from "vitest";
import {
  buildDiscoveryCursorFilter,
  loadCompleteDiscoveryQueue
} from "./discovery-queue.js";

describe("paginação integral da fila de descobertas", () => {
  it("gera cursor keyset consistente com ordenação decrescente por data e ID", () => {
    expect(buildDiscoveryCursorFilter({
      detected_at: "2026-12-03T08:01:01.953454+00:00",
      id: 985
    })).toBe(
      "detected_at.lt.2026-12-03T08:01:01.953454+00:00,"
      + "and(detected_at.eq.2026-12-03T08:01:01.953454+00:00,id.lt.985)"
    );
    expect(buildDiscoveryCursorFilter(null)).toBe("");
  });

  it("carrega todas as páginas até confirmar o fim da fila", async () => {
    const rows = [
      { id: 5, detected_at: "2026-12-03T10:00:00Z" },
      { id: 4, detected_at: "2026-12-03T10:00:00Z" },
      { id: 3, detected_at: "2026-12-02T10:00:00Z" },
      { id: 2, detected_at: "2026-12-01T10:00:00Z" }
    ];
    const calls = [];
    const fetchPage = vi.fn(async (cursor, limit) => {
      calls.push({ cursor, limit });
      const start = cursor ? rows.findIndex(row =>
        row.id === cursor.id && row.detected_at === cursor.detected_at
      ) + 1 : 0;
      return rows.slice(start, start + limit);
    });

    const result = await loadCompleteDiscoveryQueue(fetchPage, { pageSize: 2, maxRows: 10 });

    expect(result.map(row => row.id)).toEqual([5, 4, 3, 2]);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual({ cursor: null, limit: 2 });
    expect(calls[1].cursor).toEqual({ detected_at: rows[1].detected_at, id: 4 });
    expect(calls[2]).toEqual({ cursor: { detected_at: rows[3].detected_at, id: 2 }, limit: 2 });
  });

  it("falha em vez de apresentar fila parcial quando o teto é ultrapassado", async () => {
    const fetchPage = vi.fn(async (cursor, limit) => {
      const start = cursor ? cursor.id - 1 : 0;
      return Array.from({ length: limit }, (_, index) => ({
        id: 10 - start - index,
        detected_at: "2026-12-03T10:00:00Z"
      }));
    });
    await expect(loadCompleteDiscoveryQueue(fetchPage, { pageSize: 2, maxRows: 4 }))
      .rejects.toThrow(/excede o limite de segurança de 4 registros/);
  });

  it("interrompe se uma página completa não trouxer cursor válido ou novo", async () => {
    await expect(loadCompleteDiscoveryQueue(
      async () => [{ id: 1, detected_at: "invalid" }],
      { pageSize: 1, maxRows: 2 }
    )).rejects.toThrow(/Cursor de descobertas inválido/);
  });

  it("rejeita limites ou páginas inválidas", async () => {
    await expect(loadCompleteDiscoveryQueue(async () => [], { pageSize: 0 }))
      .rejects.toThrow(/pageSize/);
    await expect(loadCompleteDiscoveryQueue(async () => null))
      .rejects.toThrow(/formato ou tamanho inválido/);
  });
});
