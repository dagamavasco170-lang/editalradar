export const DISCOVERY_QUEUE_PAGE_SIZE = 500;
export const DISCOVERY_QUEUE_MAX_ROWS = 5000;

function timestampParts(value) {
  const match = /^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2})(?:\\.(\\d{1,9}))?(Z|[+-]\\d{2}:\\d{2})$/.exec(String(value || ""));
  if (!match) return null;
  const milliseconds = Date.parse(match[1] + match[3]);
  if (!Number.isFinite(milliseconds)) return null;
  const fractionalNanoseconds = Number((match[2] || "").padEnd(9, "0"));
  if (!Number.isSafeInteger(fractionalNanoseconds)) return null;
  return { milliseconds, fractionalNanoseconds };
}

function isTimestampLater(left, right) {
  return left.milliseconds > right.milliseconds
    || (left.milliseconds === right.milliseconds
      && left.fractionalNanoseconds > right.fractionalNanoseconds);
}

function isTimestampEqual(left, right) {
  return left.milliseconds === right.milliseconds
    && left.fractionalNanoseconds === right.fractionalNanoseconds;
}

function cursorTuple(cursor) {
  const id = Number(cursor?.id);
  const detectedAt = String(cursor?.detected_at || "");
  const timestamp = timestampParts(detectedAt);
  if (!Number.isSafeInteger(id) || id < 1 || timestamp === null) {
    throw new Error("Cursor de descobertas inválido; leitura completa interrompida.");
  }
  return { id, detected_at: detectedAt, timestamp };
}

export function buildDiscoveryCursorFilter(cursor) {
  if (!cursor) return "";
  const value = cursorTuple(cursor);
  return "detected_at.lt." + value.detected_at
    + ",and(detected_at.eq." + value.detected_at + ",id.lt." + value.id + ")";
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
  const seenIds = new Set();
  let cursor = null;
  let complete = false;

  while (rows.length < maxRows) {
    const limit = Math.min(pageSize, maxRows - rows.length);
    const page = await fetchPage(cursor, limit);
    if (!Array.isArray(page) || page.length > limit) {
      throw new Error("A página da fila retornou um formato ou tamanho inválido.");
    }

    let previous = cursor ? cursorTuple(cursor) : null;
    for (const row of page) {
      const current = cursorTuple(row);
      if (seenIds.has(current.id)) {
        throw new Error("A paginação da fila repetiu um registro; leitura completa interrompida.");
      }
      if (previous && (
        isTimestampLater(current.timestamp, previous.timestamp)
        || (isTimestampEqual(current.timestamp, previous.timestamp) && current.id >= previous.id)
      )) {
        throw new Error("A paginação da fila não avançou na ordem de data e ID; leitura completa interrompida.");
      }
      seenIds.add(current.id);
      rows.push(row);
      previous = current;
    }

    if (page.length < limit) {
      complete = true;
      break;
    }

    const last = page[page.length - 1];
    cursor = { detected_at: last.detected_at, id: last.id };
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
