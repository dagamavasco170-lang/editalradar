import unittest
from annotation_metrics import AnnotationError, DIMENSIONS, build_report, validate_annotation


def scores(value=3):
    return {key: value for key in DIMENSIONS}


def annotation(**changes):
    reviewer = {"reviewer_id": "expert-a", "decision": "approved", "scores": scores()}
    second = {"reviewer_id": "expert-b", "decision": "approved", "scores": scores()}
    value = {
        "schema_version": "1.0",
        "answer_key_status": "official_final",
        "decision": "approved",
        "scores": scores(),
        "reviewers": [reviewer, second],
        "reviewed_at": "2026-11-29T12:00:00Z",
        "evidence_refs": [{"title": "Gabarito oficial definitivo", "url": "https://example.gov.br/gabarito"}],
    }
    value.update(changes)
    return value


class AnnotationValidationTests(unittest.TestCase):
    def test_accepts_two_matching_independent_reviews(self):
        self.assertTrue(validate_annotation(annotation()))

    def test_rejects_missing_second_reviewer(self):
        with self.assertRaises(AnnotationError):
            validate_annotation(annotation(reviewers=[annotation()["reviewers"][0]]))

    def test_rejects_same_reviewer_twice(self):
        item = annotation()
        item["reviewers"][1]["reviewer_id"] = "expert-a"
        with self.assertRaises(AnnotationError):
            validate_annotation(item)

    def test_rejects_invalid_score_and_boolean(self):
        for value in (0, 5, True, 3.5):
            item = annotation()
            item["scores"]["factual_accuracy"] = value
            with self.subTest(value=value), self.assertRaises(AnnotationError):
                validate_annotation(item)

    def test_requires_adjudication_when_reviews_disagree(self):
        item = annotation()
        item["reviewers"][1]["scores"]["factual_accuracy"] = 2
        with self.assertRaises(AnnotationError):
            validate_annotation(item)
        item["adjudication"] = {
            "reviewer_id": "expert-c", "decision": "approved",
            "scores": {**scores(), "factual_accuracy": 2},
            "justification": "A adjudicação revisou a evidência normativa e resolveu a divergência.",
        }
        item["scores"] = item["adjudication"]["scores"]
        self.assertTrue(validate_annotation(item))

    def test_rejects_invalid_answer_key_status(self):
        with self.assertRaises(AnnotationError):
            validate_annotation(annotation(answer_key_status="unverified"))

    def test_report_stratifies_and_marks_small_samples_as_counts_only(self):
        row = {
            "id": "item-1", "exam_board": "FGV",
            "metadata": {"discipline": "Direito Constitucional", "topic": "Direitos fundamentais", "difficulty": "média"},
            "annotation": annotation(),
        }
        report = build_report([row])
        self.assertEqual(report["accepted"], 1)
        self.assertEqual(report["by_dimension"]["exam_board"]["FGV"]["cases"], 1)
        self.assertEqual(report["by_dimension"]["discipline"]["Direito Constitucional"]["cases"], 1)
        self.assertIn("Não são acurácia automática", report["metric_interpretation"])

    def test_invalid_rows_are_counted_not_silently_included(self):
        report = build_report([{"id": "bad", "annotation": None}])
        self.assertEqual(report["accepted"], 0)
        self.assertEqual(report["rejected"], 1)


if __name__ == "__main__":
    unittest.main()
