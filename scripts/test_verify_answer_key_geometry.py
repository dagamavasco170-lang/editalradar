import importlib.util
from pathlib import Path
import json
import tempfile
import unittest
import sys

SCRIPT = Path(__file__).resolve().with_name("verify_answer_key_geometry.py")
SPEC = importlib.util.spec_from_file_location("verify_answer_key_geometry", SCRIPT)
VERIFIER = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(VERIFIER)

class GeometryTests(unittest.TestCase):
    def fixture(self):
        import fitz
        temp = tempfile.TemporaryDirectory()
        root = Path(temp.name)
        pdf = root / "source.pdf"
        doc = fitz.open()
        page = doc.new_page(width=300, height=300)
        page.insert_text((30, 30), "Cargo Exemplo - 1", fontsize=12)
        mappings = []
        answers = ["B", "A", "C", "*", "E"]
        for n, answer in enumerate(answers, start=1):
            page.insert_text((30, 70 + n * 25), str(n), fontsize=12)
            page.insert_text((80, 70 + n * 25), answer, fontsize=12)
            nr = page.search_for(str(n))[-1]
            ar = page.search_for(answer)[-1]
            def bbox(rect):
                return {"x0": 20 if rect.x0 < 60 else 60, "y0": page.rect.height-rect.y1,
                        "x1": 60 if rect.x0 < 60 else 120, "y1": page.rect.height-rect.y0}
            mappings.append({"questionNumber":n,"rawAnswerToken":answer,
              "normalizedAnswer":"ANULADA" if answer=="*" else answer,"page":1,
              "numberRowIndex":n-1,"answerRowIndex":n-1,"columnIndex":0,"answerColumnIndex":1,
              "tableBBoxPdfPoints":{"x0":20,"y0":80,"x1":120,"y1":230},
              "questionCellBBox":bbox(nr),"answerCellBBox":bbox(ar)})
        doc.save(pdf)
        doc.close()
        report = root / "report.json"
        report.write_text(json.dumps({"source":{"sha256":VERIFIER.sha256_file(pdf)},
          "publication":{"allowed":False},"engines":{"camelot":{"status":"success",
          "requiresHumanReview":True,"sections":[{"heading":"Cargo Exemplo - 1",
          "pageNumbers":[1],"mappings":mappings,"eligibleForParsing":True,
          "duplicateNumbers":[],"conflictingNumbers":[],"ambiguityReasons":[]}]}}}), encoding="utf-8")
        return temp, pdf, report
    def test_complete_cells_pass(self):
        temp,pdf,report=self.fixture(); self.addCleanup(temp.cleanup)
        result=VERIFIER.verify(pdf,report,"camelot",5,1)
        self.assertEqual(result["status"],"passed")
        self.assertEqual(result["totalCellChecks"],15)
        self.assertEqual(result["pairingMatches"],5)
        self.assertEqual(result["cellChecksPassed"],15)
        self.assertEqual(result["asteriskCount"],1)
        self.assertFalse(result["publication"]["allowed"])
    def test_wrong_answer_fails(self):
        temp,pdf,report=self.fixture(); self.addCleanup(temp.cleanup)
        data=json.loads(report.read_text())
        data["engines"]["camelot"]["sections"][0]["mappings"][2]["rawAnswerToken"]="D"
        data["engines"]["camelot"]["sections"][0]["mappings"][2]["normalizedAnswer"]="D"
        report.write_text(json.dumps(data))
        result=VERIFIER.verify(pdf,report,"camelot",5,1)
        self.assertEqual(result["status"],"failed")
        self.assertIn("answer_cell_mismatch",{x["type"] for x in result["issues"]})
        self.assertEqual(result["totalCellChecks"],15)
        self.assertEqual(result["pairingMatches"],5)
        self.assertEqual(result["cellChecksPassed"],14)
    def test_answer_token_in_other_question_cell_fails_pair_geometry(self):
        temp,pdf,report=self.fixture(); self.addCleanup(temp.cleanup)
        data=json.loads(report.read_text())
        mappings=data["engines"]["camelot"]["sections"][0]["mappings"]
        mappings[0]["rawAnswerToken"]="A"
        mappings[0]["normalizedAnswer"]="A"
        mappings[0]["answerCellBBox"]=mappings[1]["answerCellBBox"]
        report.write_text(json.dumps(data))
        result=VERIFIER.verify(pdf,report,"camelot",5,1)
        self.assertEqual(result["status"],"failed")
        self.assertIn("vertical_pair_geometry_mismatch",{x["type"] for x in result["issues"]})
        self.assertEqual(result["pairingMatches"],4)

    def test_incomplete_sequence_fails(self):
        temp,pdf,report=self.fixture(); self.addCleanup(temp.cleanup)
        data=json.loads(report.read_text())
        data["engines"]["camelot"]["sections"][0]["mappings"].pop()
        report.write_text(json.dumps(data))
        result=VERIFIER.verify(pdf,report,"camelot",5,1)
        self.assertEqual(result["status"],"failed")
    def test_open_publication_gate_fails(self):
        temp,pdf,report=self.fixture(); self.addCleanup(temp.cleanup)
        data=json.loads(report.read_text()); data["publication"]["allowed"]=True
        report.write_text(json.dumps(data))
        result=VERIFIER.verify(pdf,report,"camelot",5,1)
        self.assertIn("publication_gate_not_closed",{x["type"] for x in result["issues"]})

if __name__ == "__main__":
    unittest.main()
