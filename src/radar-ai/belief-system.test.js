import { describe, expect, it } from "vitest";
import { evaluateBeliefRevision, sameBeliefScope } from "./belief-system.js";

const scope = { subject: "Direito Constitucional", jurisdiction: "Brasil", population: "concursos públicos" };
const evidence = (id, sourceId, publisherKey, sourceType, publishedAt, relation = "supports_candidate") => ({
  id, sourceId, publisherKey, sourceType,
  title: "Publicação oficial sobre o tema",
  url: "https://" + publisherKey + "/documento",
  excerpt: "Trecho verificado e suficientemente completo que fundamenta a afirmação.",
  verified: true, publishedAt, retrievedAt: "2026-11-28T19:00:00.000Z", relation,
});
const assessments = [
  { reviewerId: "reviewer-a", verdict: "supports_candidate", confidence: 0.96, rationale: "A fonte primária sustenta diretamente a afirmação proposta.", evidenceIds: ["e1"] },
  { reviewerId: "reviewer-b", verdict: "supports_candidate", confidence: 0.94, rationale: "A análise independente confirma o mesmo entendimento com as fontes.", evidenceIds: ["e2"] },
];
const candidate = { key: "cf-direitos-fundamentais", claim: "A dignidade da pessoa humana é fundamento da República.", scope };
const strongEvidence = [
  evidence("e1", "source-1", "planalto.gov.br", "official_primary", "2026-11-20"),
  evidence("e2", "source-2", "stf.jus.br", "binding_judicial", "2026-11-21"),
];

describe("Radar AI evidence-based belief revision", () => {
  it("adds a new belief only with independently sourced evidence and distinct reviewers", () => {
    const result = evaluateBeliefRevision({ candidate, evidence: strongEvidence, assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(result.accepted).toBe(true);
    expect(result.action).toBe("apply_new");
    expect(result.belief).toMatchObject({ claim: candidate.claim, version: 1, status: "active" });
  });

  it("refuses one source, model-generated evidence, and reused reviewer identity", () => {
    const oneSource = evaluateBeliefRevision({ candidate, evidence: [strongEvidence[0]], assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(oneSource.accepted).toBe(false);
    expect(oneSource.reasons).toContain("insufficient-independent-evidence");

    const modelEvidence = strongEvidence.map(item => ({ ...item, sourceType: "model_output" }));
    const selfCited = evaluateBeliefRevision({ candidate, evidence: modelEvidence, assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(selfCited.accepted).toBe(false);
    expect(selfCited.reasons).toContain("evidence-authority-too-low");

    const sameReviewer = [assessments[0], { ...assessments[1], reviewerId: "reviewer-a" }];
    const repeated = evaluateBeliefRevision({ candidate, evidence: strongEvidence, assessments: sameReviewer, now: "2026-11-28T20:00:00.000Z" });
    expect(repeated.accepted).toBe(false);
    expect(repeated.reasons).toContain("reviewers-not-independent");
  });

  it("reinforces an existing belief and retains its version history", () => {
    const current = { ...candidate, status: "active", confidence: 0.8, version: 2, evidence: strongEvidence, lastVerifiedAt: "2026-11-22T00:00:00.000Z" };
    const result = evaluateBeliefRevision({ currentBelief: current, candidate, evidence: strongEvidence, assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(result.action).toBe("reinforce");
    expect(result.belief.version).toBe(3);
    expect(result.revision.previousClaim).toBe(candidate.claim);
  });

  it("corrects a previous belief when newer authoritative evidence supports the replacement", () => {
    const current = {
      key: candidate.key, claim: "A afirmação anterior sobre o fundamento estava incorreta.",
      scope, status: "active", confidence: 0.7, version: 4,
      evidence: [
        evidence("old-1", "old-source-1", "old.gov.br", "institutional_reference", "2024-01-01", "supports_candidate"),
        evidence("old-2", "old-source-2", "old2.gov.br", "institutional_reference", "2024-01-02", "supports_candidate"),
      ],
      lastVerifiedAt: "2024-01-02T00:00:00.000Z",
      timeSensitive: true,
    };
    const result = evaluateBeliefRevision({
      currentBelief: current, candidate: { ...candidate, timeSensitive: true },
      evidence: strongEvidence, assessments, now: "2026-11-28T20:00:00.000Z",
    });
    expect(result.accepted).toBe(true);
    expect(result.action).toBe("correct_previous");
    expect(result.belief.version).toBe(5);
    expect(result.revision.previousClaim).toBe(current.claim);
  });

  it("does not replace or re-verify a time-sensitive belief with stale evidence", () => {
    const current = {
      key: candidate.key, claim: "A regra vigente é a anterior.",
      scope, status: "active", confidence: 0.8, version: 1,
      evidence: [
        evidence("old-1", "old-source-1", "old.gov.br", "institutional_reference", "2026-11-22", "supports_candidate"),
        evidence("old-2", "old-source-2", "old2.gov.br", "institutional_reference", "2026-11-22", "supports_candidate"),
      ],
      lastVerifiedAt: "2026-11-22T00:00:00.000Z", timeSensitive: true,
    };
    const stale = strongEvidence.map(item => ({ ...item, publishedAt: "2026-11-20" }));
    const result = evaluateBeliefRevision({ currentBelief: current, candidate: { ...candidate, timeSensitive: true }, evidence: stale, assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(result.accepted).toBe(false);
    expect(result.action).toBe("keep_current");
  });

  it("requires exactly matching subject, jurisdiction, and population scope", () => {
    expect(sameBeliefScope(scope, { ...scope, jurisdiction: "Portugal" })).toBe(false);
    expect(sameBeliefScope(scope, { ...scope, population: "cidadãos em geral" })).toBe(false);
    const result = evaluateBeliefRevision({
      currentBelief: { key: candidate.key, claim: "Versão atual.", scope: { ...scope, jurisdiction: "Portugal" }, status: "active", version: 1 },
      candidate, evidence: strongEvidence, assessments, now: "2026-11-28T20:00:00.000Z",
    });
    expect(result.accepted).toBe(false);
    expect(result.reasons).toContain("scope-mismatch");
  });

  it("sends contradictory candidate evidence to the contested state", () => {
    const result = evaluateBeliefRevision({
      candidate,
      evidence: [...strongEvidence, evidence("e3", "source-3", "third.gov.br", "official_primary", "2026-11-22", "contradicts_candidate")],
      assessments, now: "2026-11-28T20:00:00.000Z",
    });
    expect(result.action).toBe("contested");
    expect(result.accepted).toBe(false);
  });

  it("rejects non-HTTPS sources and evidence retrieved in the future", () => {
    const invalid = strongEvidence.map(item => ({ ...item, url: "http://example.gov.br/source" }));
    const result = evaluateBeliefRevision({ candidate, evidence: invalid, assessments, now: "2026-11-28T20:00:00.000Z" });
    expect(result.accepted).toBe(false);
    expect(result.reasons).toContain("invalid-evidence-url");
  });
});
