/** Read every row through deterministic offset pagination. The caller must provide a stable order. */
export async function readAllPages(queryFactory, { pageSize = 500, maxPages = 1000 } = {}) {
  if (typeof queryFactory !== "function") throw new TypeError("queryFactory must be a function.");
  if (!Number.isInteger(pageSize) || pageSize < 1) throw new RangeError("pageSize must be positive.");
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new RangeError("maxPages must be positive.");
  const rows = [];
  for (let page = 0; page < maxPages; page += 1) {
    const from = page * pageSize;
    const { data, error } = await queryFactory().range(from, from + pageSize - 1);
    if (error) throw error;
    const batch = Array.isArray(data) ? data : [];
    rows.push(...batch);
    if (batch.length < pageSize) return rows;
  }
  throw new Error(`Paginação excedeu o limite de segurança de ${maxPages} páginas; resultado incompleto recusado.`);
}
