import { describe, expect, it, vi } from "vitest";
import { fetchCompleteAdminInventory } from "./complete-admin-inventory.js";

describe("fetchCompleteAdminInventory", () => {
  it("combina páginas até confirmar o fim do inventário", async () => {
    const records = Array.from({ length: 7 }, (_, index) => ({
      id: index + 1,
    }));
    const fetchPage = vi.fn(async (cursor, limit) =>
      records
        .filter((record) => cursor === null || record.id > cursor)
        .slice(0, limit),
    );

    const result = await fetchCompleteAdminInventory(fetchPage, {
      pageSize: 3,
      maxRows: 10,
    });

    expect(result).toEqual(records);
    expect(fetchPage.mock.calls).toEqual([
      [null, 3],
      [3, 3],
      [6, 3],
    ]);
  });

  it("aceita inventário exatamente no limite após consultar uma linha extra", async () => {
    const records = Array.from({ length: 4 }, (_, index) => ({
      id: index + 1,
    }));
    const fetchPage = vi.fn(async (cursor, limit) =>
      records
        .filter((record) => cursor === null || record.id > cursor)
        .slice(0, limit),
    );

    const result = await fetchCompleteAdminInventory(fetchPage, {
      pageSize: 2,
      maxRows: 4,
    });

    expect(result).toEqual(records);
    expect(fetchPage).toHaveBeenLastCalledWith(4, 1);
  });

  it("rejeita inventário acima do limite em vez de retornar dados parciais", async () => {
    const fetchPage = vi.fn(async (cursor, limit) =>
      [1, 2, 3, 4, 5]
        .filter((id) => cursor === null || id > cursor)
        .slice(0, limit)
        .map((id) => ({ id })),
    );

    await expect(
      fetchCompleteAdminInventory(fetchPage, {
        pageSize: 2,
        maxRows: 4,
        overflowMessage: "Inventário excedido.",
      }),
    ).rejects.toThrow("Inventário excedido.");
  });

  it("propaga falhas de leitura sem declarar o inventário completo", async () => {
    const fetchPage = vi.fn().mockRejectedValue(new Error("Falha de rede."));

    await expect(
      fetchCompleteAdminInventory(fetchPage, {
        pageSize: 2,
        maxRows: 4,
      }),
    ).rejects.toThrow("Falha de rede.");
  });

  it("rejeita páginas sem identificador para continuar a paginação", async () => {
    await expect(
      fetchCompleteAdminInventory(async () => [{ value: "sem id" }], {
        pageSize: 1,
        maxRows: 2,
      }),
    ).rejects.toThrow("Não foi possível continuar a paginação do inventário.");
  });
});
