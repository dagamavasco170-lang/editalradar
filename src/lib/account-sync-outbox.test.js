import { describe, expect, it } from "vitest";
import {
  mergeAccountSyncOutbox,
  readAccountSyncOutbox,
  removeSyncedAccountSyncOutbox
} from "./account-sync-outbox.js";

const createStorage = () => {
  const values = new Map();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, String(value)),
    removeItem: (key) => values.delete(key)
  };
};

describe("fila local de sincronização por conta", () => {
  it("mantém alterações pendentes isoladas por usuário", () => {
    const storage = createStorage();
    mergeAccountSyncOutbox("user-a", { favorites: [1, 2] }, storage);
    mergeAccountSyncOutbox("user-b", { favorites: [3] }, storage);

    expect(readAccountSyncOutbox("user-a", storage)).toEqual({ favorites: [1, 2] });
    expect(readAccountSyncOutbox("user-b", storage)).toEqual({ favorites: [3] });
    expect(readAccountSyncOutbox("", storage)).toEqual({});
  });

  it("mescla campos sem apagar alterações anteriores e conserva o valor mais recente", () => {
    const storage = createStorage();
    mergeAccountSyncOutbox("user-a", {
      favorites: ["old"],
      alerts: [{ id: "alert-1" }]
    }, storage);
    mergeAccountSyncOutbox("user-a", {
      favorites: ["new"],
      tasks: [true, false]
    }, storage);

    expect(readAccountSyncOutbox("user-a", storage)).toEqual({
      favorites: ["new"],
      alerts: [{ id: "alert-1" }],
      tasks: [true, false]
    });
  });

  it("remove apenas campos que correspondem ao conteúdo efetivamente sincronizado", () => {
    const storage = createStorage();
    mergeAccountSyncOutbox("user-a", {
      favorites: ["new"],
      alerts: ["latest"]
    }, storage);

    // A gravação anterior terminou depois de uma alteração mais recente.
    mergeAccountSyncOutbox("user-a", { favorites: ["newer"] }, storage);
    removeSyncedAccountSyncOutbox("user-a", {
      favorites: ["new"],
      alerts: ["latest"]
    }, storage);

    expect(readAccountSyncOutbox("user-a", storage)).toEqual({
      favorites: ["newer"]
    });
  });

  it("limpa a fila após a confirmação de todos os campos correspondentes", () => {
    const storage = createStorage();
    mergeAccountSyncOutbox("user-a", {
      favorites: [1],
      tasks: [true]
    }, storage);

    removeSyncedAccountSyncOutbox("user-a", {
      favorites: [1],
      tasks: [true]
    }, storage);

    expect(readAccountSyncOutbox("user-a", storage)).toEqual({});
  });

  it("ignora campos desconhecidos e conteúdo local malformado", () => {
    const storage = createStorage();
    mergeAccountSyncOutbox("user-a", {
      favorites: [1],
      access_token: "não deve ser persistido",
      user_id: "outro usuário"
    }, storage);

    expect(readAccountSyncOutbox("user-a", storage)).toEqual({ favorites: [1] });
    storage.setItem("er-account:user-b:sync-outbox", "{json inválido");
    expect(readAccountSyncOutbox("user-b", storage)).toEqual({});
  });
});
