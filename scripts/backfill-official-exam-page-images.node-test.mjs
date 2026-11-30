import test from "node:test";
import assert from "node:assert/strict";
import { objectPath, sha256 } from "./backfill-official-exam-page-images.mjs";

test("gera caminhos estáveis para hash e página", () => {
  assert.equal(objectPath("a".repeat(64), 2), "a".repeat(64) + "/page-0002.jpg");
});

test("rejeita hash e página inválidos", () => {
  assert.throws(() => objectPath("bad", 1));
  assert.throws(() => objectPath("a".repeat(64), 0));
  assert.throws(() => objectPath("a".repeat(64), 121));
});

test("hash sha256 é determinístico", () => {
  assert.equal(sha256(Buffer.from("pdf")), sha256(Buffer.from("pdf")));
});
