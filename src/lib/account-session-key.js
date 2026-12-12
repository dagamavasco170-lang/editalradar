export function getAccountSessionKey(userId) {
  const normalizedUserId = String(userId ?? "").trim();
  return normalizedUserId ? `account:${normalizedUserId}` : "account:anonymous";
}
