import { describe, expect, it } from "vitest";
import { hasQuestionAttempt, validateTutorCandidate } from "./validation.js";

const source = {
  id: "question:42",
  url: "https://banca.example/prova.pdf",
  text: "O princípio da legalidade está previsto no caput do art. 37 da Constituição. Gabarito cadastrado: B. Justificativa: a legalidade vincula a Administração Pública.",
};
const candidate = {
  text: "A alternativa B é a correta porque a legalidade vincula a Administração Pública.",
  claims: [
    {
      text: "A legalidade vincula a Administração Pública.",
      evidence: [
        {
          sourceId: source.id,
          quote: "a legalidade vincula a Administração Pública",
        },
      ],
    },
  ],
  references: [{ sourceId: source.id, title: "Prova", url: source.url }],
  pedagogy: {
    steps: [
      "Identifique o princípio cobrado.",
      "Compare a alternativa com a justificativa cadastrada.",
    ],
    alternatives: [
      { option: "A", analysis: "Não corresponde ao fundamento apresentado." },
      { option: "B", analysis: "É compatível com a justificativa cadastrada." },
    ],
    takeaway: "A legalidade limita e orienta a atuação administrativa.",
    nextStep: "Resolva outra questão sobre princípios administrativos.",
  },
};

describe("grounded tutor response validation", () => {
  it("accepts a response with literal evidence and matching reference", () => {
    expect(validateTutorCandidate(candidate, source, ["A", "B"]).passed).toBe(
      true,
    );
  });

  it("rejects fabricated evidence", () => {
    const result = validateTutorCandidate(
      {
        ...candidate,
        claims: [
          {
            text: "A Constituição prevê supremacia absoluta.",
            evidence: [{ sourceId: source.id, quote: "supremacia absoluta" }],
          },
        ],
      },
      source,
    );
    expect(result.passed).toBe(false);
    expect(result.issues).toContain("unsupported-or-untraceable-claims");
  });

  it("rejects references to a different source URL", () => {
    const result = validateTutorCandidate(
      {
        ...candidate,
        references: [
          {
            sourceId: source.id,
            title: "Fonte falsa",
            url: "https://example.com/fake.pdf",
          },
        ],
      },
      source,
    );
    expect(result.issues).toContain("missing-matched-references");
  });

  it("rejects an explanation that omits or duplicates an alternative", () => {
    const omitted = validateTutorCandidate(
      {
        ...candidate,
        pedagogy: {
          ...candidate.pedagogy,
          alternatives: [candidate.pedagogy.alternatives[0]],
        },
      },
      source,
      ["A", "B"],
    );
    expect(omitted.issues).toContain("incomplete-alternative-analysis");

    const duplicated = validateTutorCandidate(
      {
        ...candidate,
        pedagogy: {
          ...candidate.pedagogy,
          alternatives: [
            candidate.pedagogy.alternatives[0],
            { option: "A", analysis: "Análise duplicada." },
          ],
        },
      },
      source,
      ["A", "B"],
    );
    expect(duplicated.issues).toContain("incomplete-alternative-analysis");
  });

  it("rejects incomplete pedagogical explanations", () => {
    const result = validateTutorCandidate(
      {
        ...candidate,
        pedagogy: {
          steps: ["Uma etapa"],
          alternatives: [],
          takeaway: "",
          nextStep: "",
        },
      },
      source,
    );
    expect(result.issues).toContain("incomplete-pedagogical-explanation");
  });
});

describe("tutor attempt gate", () => {
  it("accepts a prior attempt for a licensed question", () => {
    expect(
      hasQuestionAttempt(
        { attempts: [{ questionId: "licensed-42", correct: false }] },
        42,
      ),
    ).toBe(true);
  });

  it("rejects missing attempts and malformed attempt records", () => {
    expect(hasQuestionAttempt({ attempts: [] }, 42)).toBe(false);
    expect(
      hasQuestionAttempt(
        { attempts: [{ questionId: "licensed-42", correct: "false" }] },
        42,
      ),
    ).toBe(false);
  });
});
