export async function fetchCompleteAdminInventory(
  fetchPage,
  { pageSize = 500, maxRows, overflowMessage },
) {
  if (typeof fetchPage !== "function") {
    throw new TypeError("A função de leitura da página é obrigatória.");
  }
  if (!Number.isSafeInteger(pageSize) || pageSize < 1) {
    throw new RangeError("O tamanho da página deve ser um inteiro positivo.");
  }
  if (!Number.isSafeInteger(maxRows) || maxRows < 1) {
    throw new RangeError(
      "O limite do inventário deve ser um inteiro positivo.",
    );
  }

  const rows = [];
  let cursor = null;

  while (rows.length < maxRows) {
    const limit = Math.min(pageSize, maxRows - rows.length);
    const page = await fetchPage(cursor, limit);
    if (!Array.isArray(page)) {
      throw new Error("A consulta do inventário retornou uma página inválida.");
    }
    rows.push(...page);
    if (page.length < limit) return rows;

    const nextCursor = page[page.length - 1]?.id;
    if (nextCursor === null || nextCursor === undefined) {
      throw new Error("Não foi possível continuar a paginação do inventário.");
    }
    cursor = nextCursor;
  }

  const overflow = await fetchPage(cursor, 1);
  if (!Array.isArray(overflow)) {
    throw new Error("A consulta do inventário retornou uma página inválida.");
  }
  if (overflow.length) {
    throw new Error(
      overflowMessage ||
        "O inventário excedeu o limite de segurança e não será apresentado parcialmente.",
    );
  }

  return rows;
}
