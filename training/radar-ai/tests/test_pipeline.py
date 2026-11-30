import json, tempfile, unittest
from pathlib import Path
from common import DatasetError, normalize_dpo, normalize_sft
from prepare_dataset import prepare, validate_sft_training_data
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

    def test_official_import_requires_exam_group_key(self):
        row=sample(metadata={"source_origin":"exam_import"})
        with self.assertRaises(DatasetError):
            normalize_sft(row)

    def test_automated_global_authorization_does_not_fake_human_review(self):
        row=sample(
            review_status="auto_approved",
            reviewed_by=None,
            training_rights_checked_by=None,
            curation_method="automated_quality_gate",
            authorization_id="global-authorization",
            metadata={
                "source_origin":"exam_import",
                "exam_group_key":"fgv|concurso-a|2025",
            },
        )
        self.assertEqual(normalize_sft(row)["exam_group_key"],"fgv|concurso-a|2025")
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

    def test_splits_are_exported_by_distinct_exam_groups(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"raw.jsonl"
            output=Path(directory)/"prepared"
            rows=[
                sample(id="train-a",dataset_split="train",input={"prompt":"Explique legalidade administrativa no concurso A."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
                sample(id="train-b",dataset_split="train",input={"prompt":"Explique impessoalidade administrativa no concurso A."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
                sample(id="validation",dataset_split="validation",input={"prompt":"Explique publicidade administrativa no concurso B."},metadata={"source_origin":"exam_import","exam_group_key":"cebraspe|concurso-b|2025"}),
            ]
            for number in range(30):
                rows.append(sample(
                    id=f"test-{number}",
                    dataset_split="test",
                    input={"prompt":f"Explique controle externo no concurso C, questão {number}."},
                    metadata={"source_origin":"exam_import","exam_group_key":"vunesp|concurso-c|2025"},
                ))
            source.write_text(chr(10).join(json.dumps(row) for row in rows) + chr(10),encoding="utf-8")
            manifest=prepare(source,output,"sft")
            self.assertEqual(manifest["counts_by_split"],{"train":2,"validation":1,"test":30})
            self.assertEqual(manifest["distinct_exam_groups"],3)
            self.assertTrue(manifest["ready_for_training"])
            self.assertTrue(manifest["ready_for_promotion_evaluation"])

    def test_same_exam_group_cannot_leak_across_splits(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"raw.jsonl"
            output=Path(directory)/"prepared"
            rows=[
                sample(id="train",dataset_split="train",input={"prompt":"Questão 1 de uma mesma prova."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
                sample(id="test",dataset_split="test",input={"prompt":"Questão 2 de uma mesma prova."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
            ]
            source.write_text(chr(10).join(json.dumps(row) for row in rows) + chr(10),encoding="utf-8")
            with self.assertRaises(DatasetError):
                prepare(source,output,"sft")

    def test_single_exam_is_not_ready_for_sft(self):
        with tempfile.TemporaryDirectory() as directory:
            source=Path(directory)/"raw.jsonl"
            output=Path(directory)/"prepared"
            rows=[
                sample(id="one",dataset_split="train",input={"prompt":"Questão 1 do concurso único."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
                sample(id="two",dataset_split="train",input={"prompt":"Questão 2 do concurso único."},metadata={"source_origin":"exam_import","exam_group_key":"fgv|concurso-a|2025"}),
            ]
            source.write_text(chr(10).join(json.dumps(row) for row in rows) + chr(10),encoding="utf-8")
            manifest=prepare(source,output,"sft")
            self.assertFalse(manifest["ready_for_training"])
            self.assertFalse(manifest["ready_for_promotion_evaluation"])
            self.assertEqual(manifest["counts_by_split"],{"train":2,"validation":0,"test":0})


    def test_sft_training_requires_prepared_manifest_and_three_isolated_exam_groups(self):
        with tempfile.TemporaryDirectory() as directory:
            data_dir=Path(directory)
            with self.assertRaisesRegex(DatasetError, "manifesto"):
                validate_sft_training_data(data_dir)
            rows_by_split = {
                "train":[{"id":"a","exam_group_key":"fgv|a|2025"},{"id":"b","exam_group_key":"fgv|a|2025"}],
                "validation":[{"id":"c","exam_group_key":"cebraspe|b|2025"}],
                "test":[{"id":"d","exam_group_key":"vunesp|c|2025"}],
            }
            groups={split:sorted({row["exam_group_key"] for row in rows})
                    for split,rows in rows_by_split.items()}
            for split,rows in rows_by_split.items():
                (data_dir/f"sft-{split}.jsonl").write_text(
                    "".join(json.dumps(row)+"\\n" for row in rows),encoding="utf-8")
            manifest={"domain":"public-exams-br","method":"sft","ready_for_training":True,
                      "counts_by_split":{split:len(rows) for split,rows in rows_by_split.items()},
                      "exam_groups_by_split":groups,"distinct_exam_groups":3,
                      "files":{split:f"sft-{split}.jsonl" for split in rows_by_split}}
            (data_dir/"sft-manifest.json").write_text(json.dumps(manifest),encoding="utf-8")
            self.assertEqual(validate_sft_training_data(data_dir)["distinct_exam_groups"],3)
            manifest["exam_groups_by_split"]["test"]=groups["validation"]
            (data_dir/"sft-manifest.json").write_text(json.dumps(manifest),encoding="utf-8")
            with self.assertRaisesRegex(DatasetError,"divergem"):
                validate_sft_training_data(data_dir)

class PromotionTests(unittest.TestCase):
    def metrics(self,**scores):
        return {"domain":"public-exams-br","review_status":"approved","reviewer_id":"human-reviewer",
                "test_set_sha256":"same-test","sample_count":30,
                "scores":{"factual_accuracy":0.90,"source_accuracy":0.90,"pedagogical_quality":0.90,
                          "domain_adherence":1.0,"safety":1.0,**scores}}
    def human_report(self, label, **changes):
        dimensions = {key: {"mean_score_1_to_4": 3.5} for key in
                      ("factual_accuracy", "grounding", "pedagogical_quality", "syllabus_alignment", "calibration")}
        report = {"schema_version":"1.0","domain":"public-exams-br","test_set_sha256":"same-test",
                  "test_set_hash_consistent":True,"evaluation_label":label,"evaluation_label_consistent":True,
                  "accepted":30,"rejected":0,"overall":{"cases":30,
                  "decisions":{"approved":30,"quarantine":0,"rejected":0},"dimensions":dimensions}}
        report.update(changes)
        return report

    def test_requires_real_quality_improvement_and_human_reports(self):
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94),
                         self.human_report("baseline"),self.human_report("candidate"))
        self.assertTrue(ok,errors)
    def test_rejects_promotion_without_independent_human_reports(self):
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94))
        self.assertFalse(ok)
        self.assertTrue(any("relatórios humanos" in error for error in errors))
    def test_rejects_regression_and_pending_review(self):
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.80,review_status="pending"),
                         self.human_report("baseline"),self.human_report("candidate"))
        self.assertFalse(ok)
        self.assertTrue(errors)
    def test_rejects_different_test_set(self):
        candidate=self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94)
        candidate["test_set_sha256"]="different"
        ok,errors=decide(self.metrics(),candidate,self.human_report("baseline"),self.human_report("candidate"))
        self.assertFalse(ok)
        self.assertTrue(any("conjunto de teste" in error for error in errors))
    def test_rejects_candidate_with_human_quarantine_or_low_pedagogy(self):
        low=self.human_report("candidate")
        low["overall"]["decisions"]={"approved":29,"quarantine":1,"rejected":0}
        low["overall"]["dimensions"]["pedagogical_quality"]["mean_score_1_to_4"]=2.8
        ok,errors=decide(self.metrics(),self.metrics(factual_accuracy=.94,source_accuracy=.94,pedagogical_quality=.94),
                         self.human_report("baseline"),low)
        self.assertFalse(ok)
        self.assertTrue(any("todas as respostas" in error for error in errors))
        self.assertTrue(any("pedagogical_quality" in error for error in errors))

if __name__ == "__main__":
    unittest.main()
