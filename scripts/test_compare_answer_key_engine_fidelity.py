import json
import tempfile
import unittest
from pathlib import Path
import importlib.util

ROOT = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location("fidelity", ROOT / "compare_answer_key_engine_fidelity.py")
MODULE = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(MODULE)


def report(engine, mappings, sha="same-pdf"):
    return {"source": {"sha256": sha}, "engines": {engine: {
        "status": "success", "candidateMappings": mappings,
        "anchoredCandidateMappings": mappings,
        "sectionAnchoredMappingCount": len(mappings), "sectionCount": 1
    }}}


def mapping(question, answer, heading="Cargo - 1", booklet="1", shift=""):
    return {"sectionHeading": heading, "bookletNumber": booklet, "shift": shift,
            "questionNumber": question, "rawAnswerToken": answer,
            "normalizedAnswer": answer}


class FidelityTests(unittest.TestCase):
    def write(self, payload, folder, name):
        path = folder / name
        path.write_text(json.dumps(payload), encoding="utf-8")
        return path

    def test_matches_by_section_booklet_question_and_reports_agreement(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            a = self.write(report("a", [mapping(1, "B"), mapping(2, "C")]), folder, "a.json")
            b = self.write(report("b", [mapping(1, "B"), mapping(2, "C")]), folder, "b.json")
            result = MODULE.compare_reports([a, b], ["a", "b"])
            self.assertEqual(result["allEngineAgreementCount"], 2)
            self.assertEqual(result["conflicts"], [])
            self.assertFalse(result["publication"]["allowed"])
            self.assertTrue(result["visualReviewRequired"])

    def test_conflict_and_missing_are_explicit(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            a = self.write(report("a", [mapping(1, "B"), mapping(2, "C")]), folder, "a.json")
            b = self.write(report("b", [mapping(1, "D")]), folder, "b.json")
            result = MODULE.compare_reports([a, b], ["a", "b"])
            self.assertEqual(len(result["conflicts"]), 1)
            self.assertEqual(result["conflicts"][0]["questionNumber"], 1)
            self.assertEqual(len(result["missingByEngine"]["b"]), 1)
            self.assertFalse(result["publication"]["allowed"])

    def test_preserves_literal_raw_tokens_including_markers_and_case(self):
        candidates = [
            mapping(1, "b*"), mapping(2, "ANULADA"),
            {"sectionHeading": "Cargo - 1", "bookletNumber": "1", "questionNumber": 3,
             "rawAnswerToken": "x", "normalizedAnswer": "X"},
        ]
        indexed, issues = MODULE.index_candidates({"candidateMappings": candidates,
            "anchoredCandidateMappings": candidates, "sectionAnchoredMappingCount": 3, "sectionCount": 1})
        self.assertEqual(indexed[("cargo - 1", "1", "", 1)], "b*")
        self.assertEqual(indexed[("cargo - 1", "1", "", 2)], "ANULADA")
        self.assertEqual(indexed[("cargo - 1", "1", "", 3)], "x")
        self.assertEqual(issues, [])


    def test_rejects_different_pdf_hashes(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            a = self.write(report("a", [mapping(1, "B")], "pdf-a"), folder, "a.json")
            b = self.write(report("b", [mapping(1, "B")], "pdf-b"), folder, "b.json")
            with self.assertRaises(ValueError):
                MODULE.compare_reports([a, b], ["a", "b"])

    def test_unanchored_raw_candidates_are_excluded(self):
        report = {"candidateMappings": [mapping(1, "B"), mapping(2, "C")],
                  "anchoredCandidateMappings": [],
                  "sectionAnchoredMappingCount": 0, "sectionCount": 0}
        indexed, issues = MODULE.index_candidates(report)
        self.assertEqual(indexed, {})
        self.assertIn("unanchored_candidates_excluded", {item["type"] for item in issues})

    def test_uses_only_explicitly_anchored_subset(self):
        report = {"candidateMappings": [mapping(1, "B"), mapping(2, "C")],
                  "anchoredCandidateMappings": [mapping(1, "B")],
                  "sectionAnchoredMappingCount": 1, "sectionCount": 1}
        indexed, issues = MODULE.index_candidates(report)
        self.assertEqual(len(indexed), 1)
        self.assertEqual(indexed[("cargo - 1", "1", "", 1)], "B")
        self.assertIn("unanchored_candidates_excluded", {item["type"] for item in issues})

    def test_different_shifts_are_not_conflated(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            a = self.write(report("a", [mapping(1, "B", shift="manhã")]), folder, "a.json")
            b = self.write(report("b", [mapping(1, "B", shift="noite")]), folder, "b.json")
            result = MODULE.compare_reports([a, b], ["a", "b"])
            self.assertEqual(result["questionUnionCount"], 2)
            self.assertEqual(result["allEngineAgreementCount"], 0)
            self.assertFalse(any(row["crossEngineAgreement"] for row in result["questions"]))

    def test_markdown_displays_raw_and_anchored_counts(self):
        with tempfile.TemporaryDirectory() as tmp:
            folder = Path(tmp)
            payload = report("a", [mapping(1, "B")])
            engine = payload["engines"]["a"]
            engine["rawCandidateMappingCount"] = 8
            engine["anchoredCandidateMappings"] = [mapping(1, "B")]
            a = self.write(payload, folder, "a.json")
            b = self.write(report("b", [mapping(1, "B")]), folder, "b.json")
            result = MODULE.compare_reports([a, b], ["a", "b"])
            rendered = MODULE.markdown(result)
            self.assertIn("Candidatos brutos", rendered)
            self.assertIn("Mapeamentos ancorados", rendered)
            self.assertIn("| a | 8 | 1 |", rendered)

    def test_duplicate_question_key_is_fail_closed(self):
        duplicate = [mapping(1, "B"), mapping(1, "C"), mapping(1, "A")]
        indexed, issues = MODULE.index_candidates({"candidateMappings": duplicate,
            "anchoredCandidateMappings": duplicate, "sectionAnchoredMappingCount": 3, "sectionCount": 1})
        self.assertNotIn(("cargo - 1", "1", "", 1), indexed)
        self.assertEqual(len(issues), 1)
        self.assertEqual(issues[0]["type"], "duplicate_question_mapping")


if __name__ == "__main__":
    unittest.main()
