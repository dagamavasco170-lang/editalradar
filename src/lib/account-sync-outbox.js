import { safeGetItem, safeSetItem } from "./storage.js";

const SYNCABLE_FIELDS = new Set(["favorites", "alerts", "tasks", "notifications"]);

const getOutboxKey = (userId) => `er-account:${String(userId || "").trim()}:sync-outbox`;

const isPlainObject = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);

function sanitizeChanges(changes) {
  if (!isPlainObject(changes)) return {};
  const sanitized = {};
  for (const [key, value] of Object.entries(changes)) {
    if (!SYNCABLE_FIELDS.has(key)) continue;
    try {
      const serialized = JSON.stringify(value);
      if (serialized === undefined) continue;
      sanitized[key] = JSON.parse(serialized);
    } catch {
      // Ignora valores não serializáveis sem impedir o restante da fila.
    }
  }
  return sanitized;
}

function safeRemoveItem(key, storage) {
  try {
    const target = storage === undefined ? globalThis.localStorage : storage;
    if (target && typeof target.removeItem === "function") {
      target.removeItem(key);
      return true;
    }
  } catch {
    // A remoção também é best-effort em navegadores com armazenamento bloqueado.
  }
  return safeSetItem(key, "{}", storage);
}

export function readAccountSyncOutbox(userId, storage) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) return {};
  const raw = safeGetItem(getOutboxKey(normalizedUserId), storage);
  if (!raw) return {};
  try {
    return sanitizeChanges(JSON.parse(raw));
  } catch {
    return {};
  }
}

export function mergeAccountSyncOutbox(userId, changes, storage) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) return false;
  const sanitized = sanitizeChanges(changes);
  if (Object.keys(sanitized).length === 0) return true;
  const next = {
    ...readAccountSyncOutbox(normalizedUserId, storage),
    ...sanitized
  };
  return safeSetItem(getOutboxKey(normalizedUserId), JSON.stringify(next), storage);
}

export function removeSyncedAccountSyncOutbox(userId, syncedChanges, storage) {
  const normalizedUserId = String(userId || "").trim();
  if (!normalizedUserId) return false;
  const pending = readAccountSyncOutbox(normalizedUserId, storage);
  const synced = sanitizeChanges(syncedChanges);
  for (const [key, value] of Object.entries(synced)) {
    if (
      Object.prototype.hasOwnProperty.call(pending, key) &&
      JSON.stringify(pending[key]) === JSON.stringify(value)
    ) {
      delete pending[key];
    }
  }

  const key = getOutboxKey(normalizedUserId);
  if (Object.keys(pending).length === 0) return safeRemoveItem(key, storage);
  return safeSetItem(key, JSON.stringify(pending), storage);
}
