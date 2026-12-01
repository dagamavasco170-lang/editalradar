import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from structured_answer_key_extractor import (
    build_sections,
    extract_table_mappings,
    parse_answer_row,
    parse_heading,
    parse_number_row,
)


class StructuredAnswerKeyExtractorTests(unittest.TestCase):
    def test_parses_fgv_section_heading_and_keeps_booklet_identity(self):
        parsed = parse_heading("Administração e Governança - 1")
        self.assertEqual(parsed["role"], "Administração e Governança")
        self.assertEqual(parsed["bookletNumber"], "1")
        self.assertEqual(parsed["shift"], "")

    def test_parses_shift_heading(self):
        parsed = parse_heading("Analista de Controle Externo - 2 - turno manhã")
        self.assertEqual(parsed["bookletNumber"], "2")
        self.assertEqual(parsed["shift"].casefold(), "manhã")

    def test_reconstructs_number_and_answer_rows_and_preserves_annulment_symbol(self):
        matrix = [
            [str(number) for number in range(1, 7)],
            ["B", "A", "C", "*", "E", "D"],
        ]
        mappings = extract_table_mappings(matrix)
        self.assertEqual(len(mappings), 6)
        self.assertEqual([item["answerColumnIndex"] for item in mappings], [0, 1, 2, 3, 4, 5])
        annulled = mappings[3]
        self.assertEqual(annulled["questionNumber"], 4)
        self.assertEqual(annulled["rawAnswerToken"], "*")
        self.assertEqual(annulled["normalizedAnswer"], "ANULADA")

    def test_rejects_equal_counts_when_number_and_answer_cells_are_in_different_columns(self):
        matrix = [
            ["1", "2", "3", "4", "5", ""],
            ["", "A", "B", "C", "D", "E"],
        ]
        mappings = extract_table_mappings(matrix)
        self.assertEqual(mappings, [])

    def test_extracts_vertical_question_answer_pairs(self):
        matrix = [
            ["1", "B"],
            ["2", "A"],
            ["3", "*"],
            ["4", "D"],
            ["5", "E"],
        ]
        mappings = extract_table_mappings(matrix)
        self.assertEqual([item["questionNumber"] for item in mappings], [1, 2, 3, 4, 5])
        self.assertEqual([item["rawAnswerToken"] for item in mappings], ["B", "A", "*", "D", "E"])
        self.assertEqual([item["answerColumnIndex"] for item in mappings], [1, 1, 1, 1, 1])
        self.assertEqual(mappings[2]["normalizedAnswer"], "ANULADA")


    def test_rejects_mismatched_number_and_answer_cell_counts(self):
        self.assertEqual(len(parse_number_row(["1", "2", "3", "4", "5"])), 5)
        self.assertIsNone(parse_answer_row(["A", "B", "C", "D"]))

    def test_rejects_cells_with_more_than_one_answer_token(self):
        self.assertIsNone(parse_answer_row(["A", "B", "C", "D", "E*"]))

    def test_preserves_cell_order_when_empty_border_cells_are_present(self):
        matrix = [
            ["1", "", "2", "", "3", "", "4", "", "5"],
            ["B", "", "A", "", "C", "", "*", "", "E"],
        ]
        mappings = extract_table_mappings(matrix)
        self.assertEqual([item["questionNumber"] for item in mappings], [1, 2, 3, 4, 5])
        self.assertEqual([item["rawAnswerToken"] for item in mappings], ["B", "A", "C", "*", "E"])

    def test_duplicate_question_inside_same_table_is_not_silently_overwritten(self):
        matrix = [
            [str(number) for number in range(1, 6)],
            ["A", "B", "C", "D", "E"],
            [str(number) for number in range(1, 6)],
            ["A", "B", "C", "D", "E"],
        ]
        duplicates = []
        mappings = extract_table_mappings(matrix, duplicate_numbers=duplicates)
        self.assertEqual(len(mappings), 5)
        self.assertEqual(duplicates, [1, 2, 3, 4, 5])
        table = {
            "id": "table-duplicate",
            "page": 1,
            "heading": {
                "heading": "Administração e Governança - 1",
                "role": "Administração e Governança",
                "bookletNumber": "1",
                "shift": "",
            },
            "mappings": mappings,
            "duplicateNumbers": duplicates,
        }
        section = build_sections([table])[0]
        self.assertFalse(section["eligibleForParsing"])
        self.assertEqual(section["duplicateNumbers"], [1, 2, 3, 4, 5])

    def test_flags_duplicate_or_conflicting_questions_between_tables_in_same_section(self):
        first = {
            "id": "table-a",
            "page": 1,
            "heading": {
                "heading": "Administração e Governança - 1",
                "role": "Administração e Governança",
                "bookletNumber": "1",
                "shift": "",
            },
            "mappings": extract_table_mappings([
                [str(number) for number in range(1, 6)],
                ["A", "B", "C", "D", "E"],
            ]),
        }
        second = {
            "id": "table-b",
            "page": 2,
            "heading": first["heading"],
            "mappings": extract_table_mappings([
                [str(number) for number in range(1, 6)],
                ["A", "B", "C", "D", "F"],
            ]),
        }
        section = build_sections([first, second])[0]
        self.assertEqual(section["duplicateNumbers"], [1, 2, 3, 4, 5])
        self.assertEqual(section["conflictingNumbers"], [5])
        self.assertFalse(section["eligibleForParsing"])
        self.assertEqual(section["parserText"], "")


if __name__ == "__main__":
    unittest.main()
