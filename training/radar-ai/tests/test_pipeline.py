import json, tempfile, unittest
from pathlib import Path
from common import DatasetError, normalize_dpo, normalize_sft
from prepare_dataset import prepare
from promotion_gate import decide

def sample(**changes):
    row = {"id":"case-1","domain":"public-exams-br","exam_context":"exam-question",
           "task":"tutor-explanation","input":{"prompt":"Explique o princípio da legalidade para concurso público."},
           "target":"O princípio da legalidade orienta a Administração Pública conforme a Constituição e as normas aplicáveis ao certame.",
           "rubric":["correção","clareza"],"references_json":[{"title":"Constituição Federal","url":"https://www.planalto.gov.br/"}],
           "rights_status":"official_publication","review_status":"approved","reviewed_by":"reviewer-1",
           "reviewed_at":"2026-11-28T00:00:00Z","training_rights_basis":"official_publication",
           "training_rights_proof_url":"https://conhecimento.fgv.br/concursos/pcpr26",
           "training_rights_note":"Autorização para uso no treinamento confirmada pelo responsável do projeto.",
           "training_rights_checked_by":"reviewer-1","training_rights_checked_at":"2026-11-28T00:00:00Z",
           "dataset_split":"train"}
    row.update(changes)
    return row

def preference(**changes):
    row = sample()
    row.update({"pair_key":"pair-1","prompt":"O que é legalidade administrativa?",
                "chosen":"A Administração atua conforme a lei e o ordenamento jurídico.",
                "rejected":"A Administração pode agir sem qualquer limite legal."})
    row.update(changes)
    return row

class DatasetTests(unittest.TestCase):
    def test_valid_example_is_accepted(self):
        self.assertEqual(normalize_sft(sample())["domain"],"public-exams-br")
    def test_general_domain_and_context_are_rejected(self):
        for update in ({"domain":"general-assistant"},{"exam_context":"general-chat"}):
            with self.subTest(update=update), self.assertRaises(DatasetError):
                normalize_sft(sample(**update))
    def test_unreviewed_or_uncleared_examples_are_rejected(self):
        for update in ({"review_status":"pending"},{"reviewed_by":None},{"reviewed_at":None},{"rights_status":"unknown"}):
            with self.subTest(update=update), self.assertRaises(DatasetError):
                normalize_sft(sample(**update))
    def test_training_rights_need_separate_audit_and_proof(self):
        for update in ({"training_rights_basis":None},{"training_rights_proof_url":"http://invalid.test"},{"training_rights_checked_by":None},{"training_rights_note":"sem prova"}):
            with self.subTest(update=update), self.assertRaises(DatasetError):
                normalize_sft(sample(**update))
    def test_personal_data_and_http_source_are_rejected(self):
        with self.assertRaises(DatasetError):
            normalize_sft(sample(target="email aluno@example.com "+sample()["target"]))
        with self.assertRaises(DatasetError):
            normalize_sft(sample(references_json=[{"title":"fonte","url":"http://example.test"}]))
    def test_dpo_requires_distinct_reviewed_pair(self):
        self.assertEqual(normalize_dpo(preference())["chosen"][0]["content"],preference()["chosen"])
        with self.assertRaises(DatasetError):
            normalize_dpo(preference(rejected=preference()["chosen"]))
    def test_duplicate_prompts_are_not_leaked_across_splits(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"raw.jsonl"
            output=Path(directory)/"prepared"
            rows=[sample(id="train",dataset_split="train"),sample(id="test",dataset_split="test")]
            source.write_text("\n".join(json.dumps(row) for row in rows)+"\n",encoding="utf-8")
            manifest=prepare(source,output,"sft")
            self.assertEqual(manifest["counts_by_split"],{"train":1,"validation":0,"test":0})
            self.assertEqual(manifest["rejected"],1)

    def test_splits_are_exported_separately(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"raw.jsonl"
            output=Path(directory)/"prepared"
            rows=[
                sample(id="a",dataset_split="train",input={"prompt":"Explique legalidade administrativa no concurso A."}),
                sample(id="b",dataset_split="validation",input={"prompt":"Explique impessoalidade administrativa no concurso B."}),
                sample(id="c",dataset_split="test",input={"prompt":"Explique publicidade administrativa no concurso C."}),
            ]
            source.write_text(chr(10).join(json.dumps(row) for row in rows) + chr(10),encoding="utf-8")
            manifest=prepare(source,output,"sft")
            self.assertEqual(manifest["counts_by_split"],{"train":1,"validation":1,"test":1})
            self.assertTrue(manifest["ready_for_promotion_evaluation"])

class PromotionTests(unittest.TestCase):
    def metrics(self,**scores):
        return {"domain":"public-exams-br","review_status":"approved","reviewer_id":"human-reviewer",
                "test_set_sha256":"same-test","sample_count":30,
                "scores":{"factual_accuracy":0.90,"source_accuracy":0.90,"pedagogical_quality":0.90,
                          "domain_adherence":1.0,"safety":1.0,**scores}}
    def test_requires_real_quality_improvement(self):
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94))
        self.assertTrue(ok,errors)
    def test_rejects_regression_and_pending_review(self):
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.80,review_status="pending"))
        self.assertFalse(ok)
        self.assertTrue(errors)
    def test_rejects_different_test_set(self):
        candidate=self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94)
        candidate["test_set_sha256"]="different"
        ok,errors=decide(self.metrics(),candidate)
        self.assertFalse(ok)
        self.assertIn("conjuntos de teste diferentes",errors)

if __name__ == "__main__":
    unittest.main()
