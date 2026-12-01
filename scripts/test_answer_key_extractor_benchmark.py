import importlib.util
from pathlib import Path
import unittest
import tempfile
from unittest.mock import patch

SCRIPT = Path(__file__).resolve().with_name("answer_key_extractor_benchmark.py")
SPEC = importlib.util.spec_from_file_location("answer_key_extractor_benchmark", SCRIPT)
MODULE = importlib.util.module_from_spec(SPEC)
assert SPEC and SPEC.loader
SPEC.loader.exec_module(MODULE)


class AnswerKeyExtractorBenchmarkTests(unittest.TestCase):
    def test_rejects_non_official_download_hosts(self):
        with self.assertRaises(ValueError):
            MODULE.validate_public_fgv_url("https://example.com/file.pdf")
        with self.assertRaises(ValueError):
            MODULE.validate_public_fgv_url("http://conhecimento.fgv.br/file.pdf")
        with self.assertRaises(ValueError):
            MODULE.validate_public_fgv_url("https://user:pass@conhecimento.fgv.br/file.pdf")

    @patch.object(MODULE.socket, "getaddrinfo", return_value=[
        (2, 1, 6, "", ("127.0.0.1", 443)),
    ])
    def test_rejects_official_hostname_resolving_to_loopback(self, _mock_dns):
        with self.assertRaises(ValueError):
            MODULE.validate_public_fgv_url("https://conhecimento.fgv.br/file.pdf")

    @patch.object(MODULE.socket, "getaddrinfo", return_value=[
        (2, 1, 6, "", ("10.0.0.5", 443)),
    ])
    def test_rejects_official_hostname_resolving_to_private_address(self, _mock_dns):
        with self.assertRaises(ValueError):
            MODULE.validate_public_fgv_url("https://conhecimento.fgv.br/file.pdf")

    @patch.object(MODULE.socket, "getaddrinfo", return_value=[
        (2, 1, 6, "", ("93.184.216.34", 443)),
    ])
    def test_redirect_to_non_fgv_host_is_rejected_before_second_request(self, _mock_dns):
        import urllib.error
        from email.message import Message

        class FakeOpener:
            def __init__(self):
                self.calls = 0

            def open(self, request, timeout):
                self.calls += 1
                headers = Message()
                headers["Location"] = "https://example.com/evil.pdf"
                raise urllib.error.HTTPError(request.full_url, 302, "redirect", headers, None)

        fake = FakeOpener()
        with patch.object(MODULE.urllib.request, "build_opener", return_value=fake):
            with tempfile.TemporaryDirectory() as tmp:
                with self.assertRaises(ValueError):
                    MODULE.download_official_pdf(
                        "https://conhecimento.fgv.br/file.pdf", Path(tmp) / "file.pdf"
                    )
        self.assertEqual(fake.calls, 1)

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
        self.assertEqual(pages[0]["tableBboxes"], [[10, 40, 300, 100]])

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
        self.assertEqual(pages[0]["tableBboxes"], [[10, 50, 300, 120]])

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



    def test_extracts_candidate_number_answer_mappings_and_preserves_table_bbox(self):
        pages = [{
            "page": 7,
            "text": "",
            "blocks": [{"label": "Table", "bbox": [1, 2, 300, 120]}],
            "tables": [
                [
                    ["1", "2", "3", "4", "5"],
                    ["B", "A", "C", "*", "E"],
                ]
            ],
            "tableBboxes": [[1, 2, 300, 120]],
        }]
        result = MODULE.collect_candidate_mappings(pages)
        self.assertEqual(result["candidateMappingCount"], 5)
        self.assertEqual(result["tablesWithCandidateMappings"], 1)
        self.assertEqual(result["candidateMappings"][3]["rawAnswerToken"], "*")
        self.assertEqual(result["candidateMappings"][3]["normalizedAnswer"], "ANULADA")
        self.assertEqual(result["candidateMappings"][3]["page"], 7)
        self.assertEqual(result["candidateMappings"][3]["tableBBox"], [1, 2, 300, 120])
        self.assertTrue(result["requiresHumanReview"])

    def test_does_not_count_ambiguous_table_as_mappable(self):
        pages = [{
            "page": 1,
            "text": "",
            "blocks": [],
            "tables": [
                [
                    ["1", "2", "3", "4", "5", ""],
                    ["", "A", "B", "C", "D", "E"],
                ]
            ],
            "tableBboxes": [None],
        }]
        result = MODULE.collect_candidate_mappings(pages)
        self.assertEqual(result["candidateMappingCount"], 0)
        self.assertEqual(result["tablesWithoutCandidateMappings"], 1)


    def test_normalizes_bounding_boxes_from_lists_dicts_and_docling_objects(self):
        class DoclingBox:
            l = 1.25
            t = 2.5
            r = 30.75
            b = 40.0
            coord_origin = "TOPLEFT"

        self.assertEqual(MODULE.normalize_bbox([1, 2, 3, 4]), [1.0, 2.0, 3.0, 4.0])
        self.assertEqual(MODULE.normalize_bbox({"x0": 1, "y0": 2, "x1": 3, "y1": 4}),
                         {"x0": 1, "y0": 2, "x1": 3, "y1": 4})
        self.assertEqual(MODULE.normalize_bbox(DoclingBox()),
                         {"l": 1.25, "t": 2.5, "r": 30.75, "b": 40.0, "coord_origin": "TOPLEFT"})


    def test_parses_tesseract_tsv_and_computes_mean_word_confidence(self):
        tsv = (
            "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num"
            "\tleft\ttop\twidth\theight\tconf\ttext\n"
            "5\t1\t1\t1\t1\t1\t10\t20\t10\t12\t90.00\tQuestão\n"
            "5\t1\t1\t1\t1\t2\t25\t20\t8\t12\t80.00\t1\n"
            "5\t1\t1\t1\t2\t1\t10\t40\t8\t12\t-1\t"
        )
        parsed = MODULE.parse_tesseract_tsv(tsv)
        self.assertEqual(parsed["text"], "Questão 1")
        self.assertEqual(parsed["meanConfidence"], 85.0)
        self.assertEqual(parsed["wordCount"], 2)


    def test_extracts_only_aligned_tesseract_number_and_answer_rows(self):
        horizontal = MODULE.extract_aligned_text_tables("1 2 3 4 5\nB A C * E")
        self.assertEqual(horizontal, [[["1", "2", "3", "4", "5"], ["B", "A", "C", "*", "E"]]])

        vertical = MODULE.extract_aligned_text_tables("1 B 2 A 3 C 4 * 5 E")
        self.assertEqual(vertical, [[["1", "B"], ["2", "A"], ["3", "C"], ["4", "*"], ["5", "E"]]])

    def test_rejects_tesseract_rows_with_mismatched_number_and_answer_counts(self):
        self.assertEqual(MODULE.extract_aligned_text_tables("1 2 3 4 5\nA B C D"), [])


    def test_anchors_camelot_mappings_only_to_complete_cargo_booklet_sections(self):
        sections = [
            {
                "heading": "Cargo A - 1",
                "role": "Cargo A",
                "bookletNumber": "1",
                "shift": "",
                "pageNumbers": [1],
                "mappings": [
                    {"questionNumber": 1, "rawAnswerToken": "B"},
                    {"questionNumber": 2, "rawAnswerToken": "*"},
                ],
                "duplicateNumbers": [],
                "conflictingNumbers": [],
            },
            {
                "heading": "Cargo B - 1",
                "role": "Cargo B",
                "bookletNumber": "1",
                "shift": "",
                "pageNumbers": [2, 3],
                "mappings": [{"questionNumber": 1, "rawAnswerToken": "A"}],
                "duplicateNumbers": [],
                "conflictingNumbers": [],
            },
        ]
        result = MODULE.anchor_camelot_section_mappings(sections, [1, 2], expected_questions_per_section=2)
        self.assertEqual(result["sectionCount"], 1)
        self.assertEqual(result["sectionAnchoredMappingCount"], 2)
        self.assertEqual(result["partialSectionsExcluded"], 1)
        self.assertEqual(result["candidateMappings"][1]["rawAnswerToken"], "*")
        self.assertEqual(result["candidateMappings"][0]["sectionHeading"], "Cargo A - 1")

    def test_does_not_anchor_camelot_sections_with_duplicate_or_conflicting_answers(self):
        sections = [{
            "heading": "Cargo A - 1",
            "role": "Cargo A",
            "bookletNumber": "1",
            "shift": "",
            "pageNumbers": [1],
            "mappings": [{"questionNumber": 1, "rawAnswerToken": "B"}],
            "duplicateNumbers": [1],
            "conflictingNumbers": [1],
        }]
        result = MODULE.anchor_camelot_section_mappings(sections, [1], expected_questions_per_section=1)
        self.assertEqual(result["sectionCount"], 0)
        self.assertEqual(result["sectionsWithDuplicates"], 1)
        self.assertEqual(result["sectionsWithConflicts"], 1)
        self.assertEqual(result["ineligibleSectionsExcluded"], 1)
        self.assertEqual(result["sectionAnchoredMappingCount"], 0)


    def test_does_not_anchor_section_with_incomplete_question_sequence(self):
        section = {
            "heading": "Cargo A - 1",
            "role": "Cargo A",
            "bookletNumber": "1",
            "shift": "",
            "pageNumbers": [1],
            "mappings": [
                {"questionNumber": 1, "rawAnswerToken": "B"},
                {"questionNumber": 3, "rawAnswerToken": "D"},
            ],
            "duplicateNumbers": [],
            "conflictingNumbers": [],
            "eligibleForParsing": True,
        }
        result = MODULE.anchor_camelot_section_mappings([section], [1], expected_questions_per_section=3)
        self.assertEqual(result["sectionCount"], 0)
        self.assertEqual(result["sectionsWithWrongQuestionCoverage"], 1)
        self.assertEqual(result["sectionAnchoredMappingCount"], 0)


    def test_tesseract_prefers_complete_answer_mappings_over_header_confidence(self):
        high_confidence_header_only = MODULE.score_tesseract_candidate(
            "GABARITO DEFINITIVO ANALISTA", 3, 4, 99.0
        )
        lower_confidence_complete_table = MODULE.score_tesseract_candidate(
            "1 2 3 4 5\nB A C * E", 11, 10, 78.0
        )
        selected = max(
            [high_confidence_header_only, lower_confidence_complete_table],
            key=lambda item: (
                item["candidateMappingCount"],
                item["wordCount"],
                item["meanConfidence"],
            ),
        )
        self.assertEqual(selected["psm"], 11)
        self.assertEqual(selected["candidateMappingCount"], 5)
        self.assertEqual(selected["tables"][1] if len(selected["tables"]) > 1 else selected["tables"][0],
                         [["1", "2", "3", "4", "5"], ["B", "A", "C", "*", "E"]])


    def test_opendataloader_splits_native_number_answer_cells_and_keeps_cell_bbox(self):
        cells = []
        for index, value in enumerate(["1\nB", "2\nA", "3\nC", "4\n*", "5\nE"]):
            cells.append({
                "bounding box": [index * 20, 10, index * 20 + 18, 30],
                "kids": [{"type": "paragraph", "content": value}],
            })
        payload = {
            "kids": [
                {
                    "type": "heading",
                    "page number": 1,
                    "content": "Analista de Tecnologia da Informação - 1",
                    "bounding box": [10, 1, 300, 10],
                },
                {
                    "type": "table",
                    "page number": 1,
                    "bounding box": [10, 10, 300, 50],
                    "rows": [{"type": "table row", "cells": cells}],
                },
            ]
        }
        pages = MODULE.normalize_opendataloader(payload, [1])
        self.assertEqual(
            pages[0]["tables"],
            [[["1", "B", "2", "A", "3", "C", "4", "*", "5", "E"]]],
        )
        self.assertEqual(pages[0]["tableHeadings"][0]["bookletNumber"], "1")
        self.assertEqual(pages[0]["tableCellBboxes"][0][0][3], [60.0, 10.0, 78.0, 30.0])

        result = MODULE.collect_candidate_mappings(pages)
        self.assertEqual(result["candidateMappingCount"], 5)
        self.assertEqual(result["candidateMappings"][3]["rawAnswerToken"], "*")
        self.assertEqual(result["candidateMappings"][3]["normalizedAnswer"], "ANULADA")
        self.assertEqual(result["candidateMappings"][3]["sourceCellBBox"], [60.0, 10.0, 78.0, 30.0])
        self.assertEqual(result["candidateMappings"][0]["sectionHeading"],
                         "Analista de Tecnologia da Informação - 1")

        anchored = MODULE.anchor_engine_table_mappings(
            result["candidateMappings"], expected_questions_per_section=5
        )
        self.assertEqual(anchored["sectionCount"], 1)
        self.assertEqual(anchored["sectionAnchoredMappingCount"], 5)

    def test_opendataloader_rejects_cells_without_explicit_line_separated_pair(self):
        self.assertIsNone(MODULE.split_opendataloader_answer_cell("1 B"))
        self.assertIsNone(MODULE.split_opendataloader_answer_cell("Questão 1\nB"))
        self.assertEqual(MODULE.split_opendataloader_answer_cell("70\n*"), ("70", "*"))


    def test_engine_section_metrics_preserve_raw_candidates_and_count_only_complete_tables(self):
        mappings = [
            {
                "page": 1,
                "tableIndex": 0,
                "sectionHeading": "Cargo Completo - 1",
                "headingSource": "native-pdf-text-order-validated",
                "questionNumber": number,
                "rawAnswerToken": "B",
                "tableDuplicateNumbers": [],
            }
            for number in range(1, 71)
        ]
        mappings.extend(
            {
                "page": 2,
                "tableIndex": 0,
                "sectionHeading": "Cargo Incompleto - 1",
                "headingSource": "native-pdf-text-order-validated",
                "questionNumber": number,
                "rawAnswerToken": "A",
                "tableDuplicateNumbers": [],
            }
            for number in range(1, 70)
        )
        result = {
            "candidateMappings": mappings,
            "candidateMappingCount": len(mappings),
            "rawCandidateMappings": list(mappings),
            "rawCandidateMappingCount": len(mappings),
        }

        MODULE.apply_engine_section_anchors(result)

        self.assertEqual(result["sectionCount"], 1)
        self.assertEqual(result["sectionAnchoredMappingCount"], 70)
        self.assertEqual(result["sectionsWithWrongQuestionCoverage"], 1)
        self.assertEqual(result["candidateMappingCount"], 139)
        self.assertEqual(result["rawCandidateMappingCount"], 139)
        self.assertEqual(len(result["candidateMappings"]), 139)
        self.assertEqual(len(result["anchoredCandidateMappings"]), 70)
        self.assertEqual(
            result["anchoredSections"][0]["heading"],
            "Cargo Completo - 1",
        )

    def test_generic_engine_anchor_rejects_tables_with_duplicate_numbers(self):
        mappings = [
            {
                "page": 1,
                "tableIndex": 0,
                "sectionHeading": "Analista - 1",
                "questionNumber": 1,
                "rawAnswerToken": "B",
                "tableDuplicateNumbers": [1],
            },
            {
                "page": 1,
                "tableIndex": 0,
                "sectionHeading": "Analista - 1",
                "questionNumber": 2,
                "rawAnswerToken": "A",
                "tableDuplicateNumbers": [1],
            },
        ]
        result = MODULE.anchor_engine_table_mappings(mappings, expected_questions_per_section=2)
        self.assertEqual(result["sectionCount"], 0)
        self.assertEqual(result["sectionsWithDuplicates"], 1)
        self.assertEqual(result["sectionAnchoredMappingCount"], 0)


    def test_native_pdf_headings_fill_exact_table_count(self):
        headings = [
            MODULE.parse_opendataloader_section_heading("Comunicação Social - 4"),
            MODULE.parse_opendataloader_section_heading("Contabilidade - 1"),
        ]
        pages = [{
            "page": 11,
            "tables": [[["1", "B"]], [["1", "A"]]],
            "tableHeadings": [None, None],
        }]
        result = MODULE.apply_native_section_headings(pages, {11: headings})
        self.assertEqual(
            [item["heading"] for item in result[0]["tableHeadings"]],
            ["Comunicação Social - 4", "Contabilidade - 1"],
        )
        self.assertEqual(
            result[0]["tableHeadings"][0]["source"],
            "native-pdf-text-order-validated",
        )

    def test_native_pdf_headings_fail_closed_when_table_count_differs(self):
        headings = [MODULE.parse_opendataloader_section_heading("Comunicação Social - 4")]
        pages = [{
            "page": 11,
            "tables": [[["1", "B"]], [["1", "A"]]],
            "tableHeadings": [None, None],
        }]
        result = MODULE.apply_native_section_headings(pages, {11: headings})
        self.assertEqual(result[0]["tableHeadings"], [None, None])

    def test_native_pdf_headings_do_not_override_conflicting_engine_heading(self):
        headings = [MODULE.parse_opendataloader_section_heading("Contabilidade - 1")]
        pages = [{
            "page": 11,
            "tables": [[["1", "B"]]],
            "tableHeadings": [{
                "heading": "Comunicação Social - 4",
                "role": "Comunicação Social",
                "bookletNumber": "4",
                "shift": "",
            }],
        }]
        result = MODULE.apply_native_section_headings(pages, {11: headings})
        self.assertEqual(result[0]["tableHeadings"][0]["heading"], "Comunicação Social - 4")
        self.assertIsNone(result[0]["tableHeadings"][0].get("source"))


    def test_paddle_table_heading_requires_exact_native_pdf_match(self):
        pages = [{
            "page": 10,
            "tables": [[
                ["Comunicação Social - 3"],
                ["1", "2", "3"],
                ["A", "B", "C"],
            ]],
            "tableHeadings": [
                MODULE.extract_paddle_table_heading([["Comunicação Social - 3"]])
            ],
        }]
        native = {
            10: [MODULE.parse_opendataloader_section_heading("Comunicação Social - 2"),
                 MODULE.parse_opendataloader_section_heading("Comunicação Social - 3")]
        }
        result = MODULE.crosscheck_detected_section_headings(pages, native)
        self.assertEqual(
            result[0]["tableHeadings"][0]["source"],
            "paddleocr+native-pdf-exact-match",
        )

    def test_paddle_heading_ocr_typo_remains_unanchored(self):
        pages = [{
            "page": 5,
            "tables": [[["Análise de Negócio de Tl - 1"]]],
            "tableHeadings": [
                MODULE.extract_paddle_table_heading([["Análise de Negócio de Tl - 1"]])
            ],
        }]
        native = {
            5: [MODULE.parse_opendataloader_section_heading("Análise de Negócio de TI - 1")]
        }
        result = MODULE.crosscheck_detected_section_headings(pages, native)
        self.assertEqual(result[0]["tableHeadings"], [None])


    def test_paddle_image_heading_requires_exact_native_text_prefix_and_one_to_one_order(self):
        pages = [{
            "page": 1,
            "tables": [[["B"]], [["A"]]],
            "blocks": [
                {"label": "image", "content": "Cargo A - 1 1 2 3 4 5 B A"},
                {"label": "image", "content": "Cargo B - 2 1 2 3 4 5 A B"},
            ],
            "tableHeadings": [None, None],
        }]
        headings = {
            1: [
                MODULE.parse_opendataloader_section_heading("Cargo A - 1"),
                MODULE.parse_opendataloader_section_heading("Cargo B - 2"),
            ]
        }
        result = MODULE.apply_paddle_image_headings(pages, headings)
        self.assertEqual(
            [item["heading"] for item in result[0]["tableHeadings"]],
            ["Cargo A - 1", "Cargo B - 2"],
        )
        self.assertEqual(
            result[0]["tableHeadings"][0]["source"],
            "paddleocr-image-prefix+native-pdf-exact-match",
        )

    def test_paddle_image_heading_fails_closed_on_prefix_mismatch_or_count_mismatch(self):
        pages = [{
            "page": 1,
            "tables": [[["B"]], [["A"]]],
            "blocks": [
                {"label": "image", "content": "Cargo A - 1 1 2 3 4 5 B A"},
                {"label": "image", "content": "Cargo X - 2 1 2 3 4 5 A B"},
            ],
            "tableHeadings": [None, None],
        }]
        headings = {
            1: [
                MODULE.parse_opendataloader_section_heading("Cargo A - 1"),
                MODULE.parse_opendataloader_section_heading("Cargo B - 2"),
            ]
        }
        result = MODULE.apply_paddle_image_headings(pages, headings)
        self.assertEqual(result[0]["tableHeadings"], [None, None])

        result = MODULE.apply_paddle_image_headings(pages, {1: headings[1][:1]})
        self.assertEqual(result[0]["tableHeadings"], [None, None])

    def test_engine_failures_are_visible_to_ci(self):
        self.assertEqual(MODULE.failed_engine_names({
            "engines": {"camelot": {"status": "success"}, "docling": {"status": "error"}}
        }), ["docling"])
        self.assertEqual(MODULE.failed_engine_names({
            "engines": {"camelot": {"status": "success"}, "paddleocr": {"status": "success"}}
        }), [])
        self.assertEqual(MODULE.failed_engine_names({"engines": {"bad": 1}}), ["bad"])

    def test_docling_passes_page_records_not_dict_keys_to_heading_helpers(self):
        import sys
        from pathlib import Path
        from types import ModuleType, SimpleNamespace
        from unittest.mock import patch

        class FakeDocument:
            pages = {1: object()}

            def export_to_text(self, page_no, page_break_placeholder=None):
                return "official page text"

            def iterate_items(self):
                return iter([])

        class FakeConverter:
            def __init__(self, format_options):
                self.format_options = format_options

            def convert(self, pdf_path):
                return SimpleNamespace(document=FakeDocument())

        docling = ModuleType("docling")
        docling.__path__ = []
        datamodel = ModuleType("docling.datamodel")
        datamodel.__path__ = []
        base_models = ModuleType("docling.datamodel.base_models")
        base_models.InputFormat = SimpleNamespace(PDF="pdf")
        pipeline_options = ModuleType("docling.datamodel.pipeline_options")
        pipeline_options.PdfPipelineOptions = lambda: SimpleNamespace(do_ocr=True)
        document_converter = ModuleType("docling.document_converter")
        document_converter.DocumentConverter = FakeConverter
        document_converter.PdfFormatOption = lambda pipeline_options: pipeline_options

        modules = {
            "docling": docling,
            "docling.datamodel": datamodel,
            "docling.datamodel.base_models": base_models,
            "docling.datamodel.pipeline_options": pipeline_options,
            "docling.document_converter": document_converter,
        }
        with patch.dict(sys.modules, modules):
            with patch.object(MODULE, "extract_native_section_headings", return_value={}):
                pages = MODULE.run_docling(Path("official.pdf"), [1])

        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0]["page"], 1)
        self.assertEqual(pages[0]["text"], "official page text")
        self.assertEqual(pages[0]["tableHeadings"], [])

    def test_paddleocr_passes_page_records_not_dict_keys_to_heading_helpers(self):
        from pathlib import Path
        from types import SimpleNamespace
        from unittest.mock import patch

        class FakePipeline:
            def predict(self, input):
                return []

        fake_module = SimpleNamespace(
            PPStructureV3=lambda **kwargs: FakePipeline()
        )
        with patch.dict("sys.modules", {"paddleocr": fake_module}):
            with patch.object(MODULE, "extract_native_section_headings", return_value={}):
                pages = MODULE.run_paddleocr(
                    Path("official.pdf"),
                    [1],
                    {1: Path("rendered-page.png")},
                )

        self.assertEqual(len(pages), 1)
        self.assertEqual(pages[0]["page"], 1)
        self.assertEqual(pages[0]["tableHeadings"], [])


if __name__ == "__main__":
    unittest.main()
