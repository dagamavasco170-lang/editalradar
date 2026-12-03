import { createHash } from "node:crypto";

/** Canonical JSON: recursively sorts object keys while preserving array order. */
export function canonicalJson(value) {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function hashSourceSnapshot(snapshot) {
  return createHash("sha256").update(canonicalJson(snapshot)).digest("hex");
}
