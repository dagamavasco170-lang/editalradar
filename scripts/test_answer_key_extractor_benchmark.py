import importlib.util
from pathlib import Path
import unittest

SCRIPT = Path(__file__).resolve().with_name("answer_key_extractor_benchmark.py")
SPEC = importlib.util.spec_from_file_location("answer_key_extractor_benchmark", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class AnswerKeyExtractorBenchmarkTests(unittest.TestCase):
    def test_parses_page_ranges_and_deduplicates(self):
        self.assertEqual(
            MODULE.parse_page_selection("1-4,4,7,9-10", 12),
            [1, 2, 3, 4, 7, 9, 10],
        )

    def test_rejects_out_of_range_and_invalid_page_ranges(self):
        with self.assertRaises(ValueError):
            MODULE.parse_page_selection("1-13", 12)
        with self.assertRaises(ValueError):
            MODULE.parse_page_selection("4-2", 12)
        with self.assertRaises(ValueError):
            MODULE.parse_page_selection("one", 12)

    def test_converts_one_based_pages_to_surya_zero_based_ranges(self):
        self.assertEqual(
            MODULE.page_range_for_surya([1, 2, 3, 6, 9, 10, 11]),
            "0-2,5,8-10",
        )

    def test_extracts_html_table_cells_without_rewriting_tokens(self):
        source = (
            "<table><tr><th>Questão</th><th>Gabarito</th></tr>"
            "<tr><td>1</td><td>B</td></tr>"
            "<tr><td>2</td><td>*</td></tr></table>"
        )
        self.assertEqual(
            MODULE.parse_html_tables(source),
            [[["Questão", "Gabarito"], ["1", "B"], ["2", "*"]]],
        )

    def test_normalizes_opendataloader_json_and_keeps_page_and_table_cells(self):
        payload = {
            "kids": [
                {
                    "type": "heading",
                    "page number": 3,
                    "content": "Analista - 1",
                    "bounding box": [10, 20, 80, 30],
                },
                {
                    "type": "table",
                    "page number": 3,
                    "bounding box": [10, 40, 300, 100],
                    "rows": [
                        {"type": "table row", "cells": [
                            {"kids": [{"type": "paragraph", "content": "1"}]},
                            {"kids": [{"type": "paragraph", "content": "B"}]},
                        ]},
                        {"type": "table row", "cells": [
                            {"kids": [{"type": "paragraph", "content": "2"}]},
                            {"kids": [{"type": "paragraph", "content": "*"}]},
                        ]},
                    ],
                },
            ]
        }
        pages = MODULE.normalize_opendataloader(payload, [3])
        self.assertEqual(pages[0]["page"], 3)
        self.assertIn("Analista - 1", pages[0]["text"])
        self.assertEqual(pages[0]["tables"], [[["1", "B"], ["2", "*"]]])

    def test_normalizes_surya_blocks_with_html_tables_and_bboxes(self):
        payload = {
            "official-answer-key": [
                {
                    "blocks": [
                        {
                            "label": "SectionHeader",
                            "html": "<h2>Analista - 1</h2>",
                            "bbox": [10, 20, 300, 40],
                        },
                        {
                            "label": "Table",
                            "html": "<table><tr><td>1</td><td>B</td></tr>"
                                    "<tr><td>2</td><td>*</td></tr></table>",
                            "bbox": [10, 50, 300, 120],
                        },
                    ]
                }
            ]
        }
        pages = MODULE.normalize_surya(payload, "official-answer-key", [1])
        self.assertIn("Analista - 1", pages[0]["text"])
        self.assertEqual(pages[0]["tables"], [[["1", "B"], ["2", "*"]]])
        self.assertEqual(pages[0]["blocks"][1]["bbox"], [10, 50, 300, 120])

    def test_parses_lighton_grounding_and_preserves_original_star(self):
        raw = (
            "![title](10,20,300,40) Analista - 1\n"
            "![table](10,50,300,120) "
            "<table><tr><td>1</td><td>B</td></tr><tr><td>2</td><td>*</td></tr></table>"
        )
        blocks = MODULE.parse_lighton_grounding(raw)
        self.assertEqual(len(blocks), 2)
        self.assertEqual(blocks[1]["label"], "table")
        self.assertEqual(blocks[1]["tables"], [[["1", "B"], ["2", "*"]]])
        self.assertEqual(blocks[1]["bboxNormalized1000"], [10, 50, 300, 120])


if __name__ == "__main__":
    unittest.main()
