from __future__ import annotations

import tempfile
import unittest
from pathlib import Path

from PIL import Image, ImageDraw

from scripts.preprocess_circled_option_markers import normalize_circled_option_markers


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
                draw.ellipse((left, top, left + 24, top + 24), fill="black")
                for y, row in enumerate(glyphs["ABCDE"[index % 5]]):
                    for x, bit in enumerate(row):
                        if bit == "1":
                            draw.point((left + 7 + x, top + 5 + y), fill="white")
                rows.append(f"5\t1\t1\t1\t{index + 1}\t1\t{left}\t{top}\t24\t24\t90\tO")
        image.save(image_path)
        tsv_path.write_text("\n".join(rows) + "\n", encoding="utf-8")
        return image_path, tsv_path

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
