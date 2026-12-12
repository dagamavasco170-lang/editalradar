import { describe, expect, it } from "vitest";
import { normalizeTopicIdentity } from "./topic-identity.js";

describe("normalizeTopicIdentity", () => {
  it("trims discipline and topic before building the shared key", () => {
    expect(
      normalizeTopicIdentity({ discipline: " Português ", topic: " Crase " }),
    ).toEqual({
      discipline: "Português",
      topic: "Crase",
      key: "Português::Crase",
    });
  });

  it("uses the normalized discipline when a topic is missing", () => {
    expect(normalizeTopicIdentity({ discipline: " Direito " })).toEqual({
      discipline: "Direito",
      topic: "Direito",
      key: "Direito::Direito",
    });
  });

  it("uses stable fallbacks for empty values", () => {
    expect(normalizeTopicIdentity({ discipline: "  ", topic: "  " })).toEqual({
      discipline: "Outras",
      topic: "Outras",
      key: "Outras::Outras",
    });
  });
});
