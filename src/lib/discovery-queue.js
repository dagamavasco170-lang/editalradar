export const DISCOVERY_QUEUE_PAGE_SIZE = 500;
export const DISCOVERY_QUEUE_MAX_ROWS = 5000;

export function buildDiscoveryCursorFilter(cursor) {
  if (!cursor) return "";
  const id = Number(cursor.id);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new Error("Cursor de descobertas inválido; leitura completa interrompida.");
  }
  // The primary key is unique and monotonic; it gives a stable keyset order.
  return "id.lt." + id;
}

export async function loadCompleteDiscoveryQueue(
  fetchPage,
  { pageSize = DISCOVERY_QUEUE_PAGE_SIZE, maxRows = DISCOVERY_QUEUE_MAX_ROWS } = {}
) {
  if (typeof fetchPage !== "function") throw new TypeError("fetchPage precisa ser uma função.");
  if (!Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 1000) {
    throw new RangeError("pageSize precisa estar entre 1 e 1000.");
  }
  if (!Number.isSafeInteger(maxRows) || maxRows < pageSize) {
    throw new RangeError("maxRows precisa ser um inteiro maior ou igual ao pageSize.");
  }

  const rows = [];
  let cursor = null;
  let complete = false;

  while (rows.length < maxRows) {
    const limit = Math.min(pageSize, maxRows - rows.length);
    const page = await fetchPage(cursor, limit);
    if (!Array.isArray(page) || page.length > limit) {
      throw new Error("A página da fila retornou um formato ou tamanho inválido.");
    }
    rows.push(...page);
    if (page.length < limit) {
      complete = true;
      break;
    }
    const last = page[page.length - 1];
    const nextCursor = { id: last?.id };
    buildDiscoveryCursorFilter(nextCursor);
    if (cursor && Number(cursor.id) === Number(nextCursor.id)) {
      throw new Error("A paginação da fila não avançou; leitura completa interrompida.");
    }
    cursor = nextCursor;
  }

  if (!complete && rows.length === maxRows) {
    const overflow = await fetchPage(cursor, 1);
    if (!Array.isArray(overflow)) {
      throw new Error("Não foi possível confirmar o limite da fila; leitura incompleta.");
    }
    if (overflow.length > 0) {
      throw new Error(
        "A fila excede o limite de segurança de " + maxRows
        + " registros. A lista parcial não foi apresentada; é necessária revisão operacional."
      );
    }
    complete = true;
  }

  if (!complete) throw new Error("Não foi possível confirmar a leitura integral da fila administrativa.");
  return rows;
}
