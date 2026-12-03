import { describe, expect, it, vi } from "vitest";
import {
  buildDiscoveryCursorFilter,
  loadCompleteDiscoveryQueue
} from "./discovery-queue.js";

describe("paginação integral da fila de descobertas", () => {
  it("gera cursor composto por detected_at e id para ordenação decrescente estável", () => {
    const timestamp = "2026-12-03T10:00:00.123456Z";
    expect(buildDiscoveryCursorFilter({ detected_at: timestamp, id: 985 })).toBe(
      "detected_at.lt." + timestamp
      + ",and(detected_at.eq." + timestamp + ",id.lt.985)"
    );
    expect(buildDiscoveryCursorFilter(null)).toBe("");
  });

  it("rejeita cursor sem timestamp ISO válido ou sem id positivo", () => {
    expect(() => buildDiscoveryCursorFilter({ id: 985 })).toThrow(/Cursor de descobertas inválido/);
    expect(() => buildDiscoveryCursorFilter({ detected_at: "ontem", id: 985 }))
      .toThrow(/Cursor de descobertas inválido/);
    expect(() => buildDiscoveryCursorFilter({ detected_at: "2026-12-03T10:00:00Z", id: 0 }))
      .toThrow(/Cursor de descobertas inválido/);
  });

  it("carrega todas as páginas pela ordem cronológica, inclusive ids fora de ordem e timestamps repetidos", async () => {
    const rows = [
      { id: 20, detected_at: "2026-12-03T12:00:00.000000Z" },
      { id: 4, detected_at: "2026-12-03T11:00:00.000002Z" },
      { id: 18, detected_at: "2026-12-03T11:00:00.000001Z" },
      { id: 15, detected_at: "2026-12-03T11:00:00.000001Z" },
      { id: 31, detected_at: "2026-12-03T10:00:00.000000Z" }
    ];
    const calls = [];
    const fetchPage = vi.fn(async (cursor, limit) => {
      calls.push({ cursor, limit });
      const remaining = cursor
        ? rows.filter(row => row.detected_at < cursor.detected_at
          || (row.detected_at === cursor.detected_at && row.id < cursor.id))
        : rows;
      return remaining.slice(0, limit);
    });

    const result = await loadCompleteDiscoveryQueue(fetchPage, { pageSize: 2, maxRows: 10 });

    expect(result.map(row => row.id)).toEqual([20, 4, 18, 15, 31]);
    expect(calls).toHaveLength(3);
    expect(calls[0]).toEqual({ cursor: null, limit: 2 });
    expect(calls[1].cursor).toEqual({ detected_at: "2026-12-03T11:00:00.000002Z", id: 4 });
    expect(calls[2].cursor).toEqual({ detected_at: "2026-12-03T11:00:00.000001Z", id: 15 });
  });

  it("falha em vez de apresentar fila parcial quando o teto é ultrapassado", async () => {
    const timestamp = "2026-12-03T10:00:00Z";
    const rows = [10, 9, 8, 7, 6].map(id => ({ id, detected_at: timestamp }));
    const fetchPage = vi.fn(async (cursor, limit) => {
      const remaining = cursor ? rows.filter(row => row.id < cursor.id) : rows;
      return remaining.slice(0, limit);
    });
    await expect(loadCompleteDiscoveryQueue(fetchPage, { pageSize: 2, maxRows: 4 }))
      .rejects.toThrow(/excede o limite de segurança de 4 registros/);
  });

  it("interrompe se uma página completa não trouxer cursor válido ou repetir um registro", async () => {
    await expect(loadCompleteDiscoveryQueue(
      async () => [{ id: 0, detected_at: "2026-12-03T10:00:00Z" }],
      { pageSize: 1, maxRows: 2 }
    )).rejects.toThrow(/Cursor de descobertas inválido/);

    const row = { id: 5, detected_at: "2026-12-03T10:00:00Z" };
    const fetchRepeated = vi.fn()
      .mockResolvedValueOnce([row])
      .mockResolvedValueOnce([row]);
    await expect(loadCompleteDiscoveryQueue(fetchRepeated, { pageSize: 1, maxRows: 3 }))
      .rejects.toThrow(/repetiu um registro/);
  });

  it("rejeita limites ou páginas inválidas", async () => {
    await expect(loadCompleteDiscoveryQueue(async () => [], { pageSize: 0 }))
      .rejects.toThrow(/pageSize/);
    await expect(loadCompleteDiscoveryQueue(async () => null))
      .rejects.toThrow(/formato ou tamanho inválido/);
  });

  it("interrompe se os resultados violarem a ordem decrescente do cursor composto", async () => {
    const fetchPage = vi.fn()
      .mockResolvedValueOnce([{ id: 5, detected_at: "2026-12-03T10:00:00Z" }])
      .mockResolvedValueOnce([{ id: 6, detected_at: "2026-12-03T10:00:00Z" }]);
    await expect(loadCompleteDiscoveryQueue(fetchPage, { pageSize: 1, maxRows: 3 }))
      .rejects.toThrow(/não avançou na ordem detected_at\/id/);
  });
});
