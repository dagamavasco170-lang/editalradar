from __future__ import annotations

import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from PIL import Image, ImageDraw

from scripts.preprocess_circled_option_markers import (
    marker_lane_anchors,
    normalize_circled_option_markers,
    recognize_marker_label,
)


class CircledOptionMarkerTests(unittest.TestCase):
    def _fixture(self, root: Path) -> tuple[Path, Path]:
        image_path, tsv_path = root / "page.png", root / "page.tsv"
        image = Image.new("RGB", (420, 440), "white")
        draw = ImageDraw.Draw(image)
        glyphs = {
            "A": ("00100", "01010", "10001", "11111", "10001", "10001", "10001"),
            "B": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
            "C": ("01111", "10000", "10000", "10000", "10000", "10000", "01111"),
            "D": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
            "E": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
        }
        header = (
            "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num"
            "\tleft\ttop\twidth\theight\tconf\ttext"
        )
        rows = [header]
        for lane in (70, 280):
            for index in range(8):
                top, left = 45 + index * 48 - 12, lane - 12
                draw.ellipse(
                    (left, top, left + 24, top + 24),
                    fill="white",
                    outline="black",
                    width=4,
                )
                for y, row in enumerate(glyphs["ABCDE"[index % 5]]):
                    for x, bit in enumerate(row):
                        if bit == "1":
                            draw.rectangle(
                                (
                                    left + 7 + x * 2,
                                    top + 5 + y * 2,
                                    left + 8 + x * 2,
                                    top + 6 + y * 2,
                                ),
                                fill="black",
                            )
                rows.append(f"5\t1\t1\t1\t{index + 1}\t1\t{left}\t{top}\t24\t24\t90\tO")
        image.save(image_path)
        tsv_path.write_text("\n".join(rows) + "\n", encoding="utf-8")
        return image_path, tsv_path

    def test_detects_circles_when_page_rules_cross_touch_and_border_them(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image_path, tsv_path = self._fixture(root)
            with Image.open(image_path) as source:
                ruled = source.copy()
            draw = ImageDraw.Draw(ruled)
            # Full-width rules cross marker centers; vertical rules intersect
            # the other lane; page borders and a tangent rule must not merge
            # with or hide the circular outlines.
            for index in range(8):
                center_y = 45 + index * 48
                draw.line((0, center_y, 419, center_y), fill="black", width=2)
            draw.line((70, 0, 70, 439), fill="black", width=2)
            draw.line((280, 0, 280, 439), fill="black", width=2)
            draw.line((0, 33, 419, 33), fill="black", width=1)
            draw.rectangle((8, 8, 12, 431), outline="black", width=1)
            ruled.save(image_path)

            def recognize_marker(grayscale, box, scratch_dir, marker_index):
                left, top, width, height = box
                return {
                    "left": left,
                    "top": top,
                    "width": width,
                    "height": height,
                    "label": "A",
                    "psm": 13,
                    "polarity": "normal",
                }

            output_path = root / "normalized.png"
            with patch(
                "scripts.preprocess_circled_option_markers.recognize_marker_label",
                side_effect=recognize_marker,
            ):
                result = normalize_circled_option_markers(
                    image_path,
                    tsv_path,
                    output_path,
                )

            self.assertTrue(result["applied"])
            self.assertEqual(result["markerCount"], 16)
            self.assertEqual(result["laneCount"], 2)
            self.assertEqual(result["laneAnchors"], [70.0, 280.0])

    def test_keeps_a_column_with_only_one_complete_five_option_question(self) -> None:
        anchors = marker_lane_anchors(
            [70.0] * 5 + [280.0] * 8,
            page_width=420,
        )

        self.assertEqual(sorted(anchors), [70.0, 280.0])

    def test_selects_image_verified_lanes_when_tsv_has_sparse_and_decoy_columns(
        self,
    ) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image_path, tsv_path = self._fixture(root)
            tsv_lines = tsv_path.read_text(encoding="utf-8").splitlines()
            header, *rows = tsv_lines

            retained_rows = []
            left_lane_words = 0
            for row in rows:
                columns = row.split("\t")
                if columns[0] == "5" and columns[6] == "58":
                    left_lane_words += 1
                    if left_lane_words > 3:
                        continue
                retained_rows.append(row)

            # These text columns have no circular components in the image and
            # must not displace either real option-marker lane.
            word_number = 20
            for left in (140, 210):
                for index in range(3):
                    decoy = [
                        "5",
                        "1",
                        "1",
                        "1",
                        str(index + 1),
                        str(word_number),
                        str(left),
                        str(20 + index * 40),
                        "20",
                        "20",
                        "90",
                        "texto",
                    ]
                    retained_rows.append("\t".join(decoy))
                    word_number += 1
            tsv_path.write_text(
                "\n".join([header, *retained_rows]) + "\n",
                encoding="utf-8",
            )

            def recognize_marker(grayscale, box, scratch_dir, marker_index):
                left, top, width, height = box
                return {
                    "left": left,
                    "top": top,
                    "width": width,
                    "height": height,
                    "label": "A",
                    "psm": 13,
                    "polarity": "normal",
                }

            output_path = root / "normalized.png"
            with patch(
                "scripts.preprocess_circled_option_markers.recognize_marker_label",
                side_effect=recognize_marker,
            ):
                result = normalize_circled_option_markers(
                    image_path,
                    tsv_path,
                    output_path,
                )

            self.assertTrue(result["applied"])
            self.assertEqual(result["markerCount"], 16)
            self.assertEqual(result["laneCount"], 2)
            self.assertEqual(result["laneAnchors"], [70.0, 280.0])

    def test_inverts_only_repeated_verified_circle_boxes(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image_path, tsv_path = self._fixture(root)
            original = image_path.read_bytes()
            output_path = root / "normalized.png"
            result = normalize_circled_option_markers(image_path, tsv_path, output_path)
            self.assertTrue(result["applied"])
            self.assertEqual(result["markerCount"], 16)
            self.assertEqual(result["laneCount"], 2)
            self.assertEqual(image_path.read_bytes(), original)
            self.assertNotEqual(output_path.read_bytes(), original)

    def test_accepts_only_one_explicit_A_to_E_glyph_from_tesseract(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.new("L", (40, 40), "white")
            output = root / "marker.png"
            image.save(output)

            with patch(
                "scripts.preprocess_circled_option_markers.subprocess.check_output",
                return_value="B",
            ) as recognize:
                marker = recognize_marker_label(
                    image,
                    (5, 5, 30, 30),
                    root,
                    1,
                )

            self.assertEqual(marker["label"], "B")
            self.assertEqual(marker["psm"], 13)
            recognize.assert_called_once()

    def test_rejects_ambiguous_multi_character_glyph_output(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image = Image.new("L", (40, 40), "white")

            with patch(
                "scripts.preprocess_circled_option_markers.subprocess.check_output",
                side_effect=["BC", "O", "DE", "CD"],
            ):
                marker = recognize_marker_label(
                    image,
                    (5, 5, 30, 30),
                    root,
                    2,
                )

            self.assertIsNone(marker)

    def test_no_repeated_geometry_leaves_output_uncreated(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            image_path, tsv_path = root / "page.png", root / "empty.tsv"
            Image.new("RGB", (400, 400), "white").save(image_path)
            tsv_path.write_text(
                "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num"
                "\tleft\ttop\twidth\theight\tconf\ttext\n",
                encoding="utf-8",
            )
            output_path = root / "normalized.png"
            result = normalize_circled_option_markers(image_path, tsv_path, output_path)
            self.assertFalse(result["applied"])
            self.assertFalse(output_path.exists())


if __name__ == "__main__":
    unittest.main()
