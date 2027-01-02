#!/usr/bin/env python3
"""Find and read repeated circular option labels without altering source images."""

from __future__ import annotations

import argparse
import csv
import json
import math
import statistics
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path
from typing import Any

DARK_THRESHOLD = 85
MAX_PAGE_PIXELS = 12_000_000
MAX_COMPONENTS = 300
ALLOWED_OPTION_LABELS = frozenset("ABCDE")


def read_word_centers(tsv_path: Path, page_width: int) -> list[float]:
    centers: list[float] = []
    with tsv_path.open("r", encoding="utf-8", newline="") as stream:
        reader = csv.DictReader(stream, delimiter="\t")
        required = {"level", "left", "top", "width", "height", "text"}
        if not reader.fieldnames or not required.issubset(reader.fieldnames):
            raise ValueError("Cabeçalho TSV do Tesseract incompleto.")

        for row in reader:
            if row.get("level") != "5" or not (row.get("text") or "").strip():
                continue

            try:
                left = int(row["left"])
                width = int(row["width"])
                height = int(row["height"])
            except (TypeError, ValueError):
                continue

            if left < 0 or width <= 0 or height <= 0 or left + width > page_width + 2:
                continue

            ratio = width / height
            if 12 <= width <= 45 and 12 <= height <= 42 and 0.65 <= ratio <= 1.4:
                centers.append(left + width / 2)

    return centers


def marker_lane_anchors(centers: list[float], page_width: int) -> list[float]:
    bins = Counter(round(center / 5) * 5 for center in centers)
    seeds = sorted(
        value
        for value, count in bins.items()
        if (count >= 2 and page_width * 0.02 <= value <= page_width * 0.78)
    )
    clusters: list[list[int]] = []

    for center in seeds:
        if clusters and center - clusters[-1][-1] <= 20:
            clusters[-1].append(center)
        else:
            clusters.append([center])

    candidates: list[tuple[float, int]] = []
    for cluster in clusters:
        samples = [
            value
            for value in centers
            if min(cluster) - 10 <= value <= max(cluster) + 10
        ]
        if len(samples) >= 3:
            candidates.append((float(statistics.median(samples)), len(samples)))

    # TSV word density is only a candidate signal. Return a bounded set so the
    # image-based circle detector can validate lanes before the two are chosen.
    candidates.sort(key=lambda item: (-item[1], item[0]))
    return [anchor for anchor, _ in candidates[:8]]


def find_marker_boxes(
    image: Any,
    anchor: float,
) -> list[tuple[int, int, int, int]]:
    """Find circular outlines by radial coverage, not connected components.

    Page rules can touch or cross a marker and merge its pixels with nearby
    text into one connected component. Sampling the expected circular perimeter
    makes the detector tolerant of a few intersections without deleting or
    modifying any source pixels.
    """
    pixels = image.load()
    width, height = image.size
    center_x = int(round(anchor))
    candidates: list[tuple[float, int, int, float]] = []

    for center_y in range(14, height - 14):
        best: tuple[float, int, int, float] | None = None
        for candidate_x in range(max(12, center_x - 3), min(width - 12, center_x + 4)):
            for radius in (10.5, 11.5, 12.5):
                hits = [0, 0, 0, 0]
                for sample in range(72):
                    angle = sample * math.tau / 72
                    hit = False
                    for radial_offset in (-1.0, 0.0, 1.0):
                        distance = radius + radial_offset
                        x = int(round(candidate_x + math.cos(angle) * distance))
                        y = int(round(center_y + math.sin(angle) * distance))
                        if 0 <= x < width and 0 <= y < height and pixels[x, y] < DARK_THRESHOLD:
                            hit = True
                            break
                    if hit:
                        hits[sample // 18] += 1

                total = sum(hits)
                coverage = total / 72
                quadrant_coverage = min(hits) / 18
                if coverage < 0.58 or quadrant_coverage < 0.44:
                    continue
                score = coverage + quadrant_coverage * 0.25
                if best is None or score > best[0]:
                    best = (score, candidate_x, center_y, radius)

        if best is not None:
            candidates.append(best)

    # Adjacent y coordinates describe the same physical circle. Keep only the
    # strongest center for each marker before returning top-to-bottom boxes.
    selected: list[tuple[float, int, int, float]] = []
    for candidate in sorted(candidates, key=lambda item: (-item[0], item[2], item[1])):
        if any(abs(candidate[2] - item[2]) < 17 and abs(candidate[1] - item[1]) <= 4 for item in selected):
            continue
        selected.append(candidate)
        if len(selected) > MAX_COMPONENTS:
            return []

    return [
        (center_x - 12, center_y - 12, 25, 25)
        for _, center_x, center_y, _ in sorted(selected, key=lambda item: (item[2], item[1]))
    ]


def recognize_marker_label(
    grayscale: Any,
    box: tuple[int, int, int, int],
    scratch_dir: Path,
    marker_index: int,
) -> dict[str, Any] | None:
    from PIL import Image, ImageOps

    left, top, width, height = box
    # Remove the circular outline and leave the printed glyph plus a small margin.
    crop = grayscale.crop(
        (
            max(0, left + 2),
            max(0, top + 2),
            min(grayscale.width, left + width - 2),
            min(grayscale.height, top + height - 2),
        )
    )
    if crop.width < 8 or crop.height < 8:
        return None

    glyph_path = scratch_dir / f"marker-{marker_index:04d}.png"
    for polarity, candidate in (
        ("normal", crop),
        ("inverted", ImageOps.invert(crop)),
    ):
        glyph_image = ImageOps.autocontrast(candidate).resize(
            (crop.width * 8, crop.height * 8),
            Image.Resampling.LANCZOS,
        )
        glyph_image.save(glyph_path, format="PNG", optimize=True)
        for psm in (13, 10):
            try:
                output = subprocess.check_output(
                    [
                        "tesseract",
                        str(glyph_path),
                        "stdout",
                        "-l",
                        "eng",
                        "--psm",
                        str(psm),
                        "-c",
                        "tessedit_char_whitelist=ABCDE",
                    ],
                    encoding="utf-8",
                    stderr=subprocess.DEVNULL,
                    timeout=8,
                )
            except (OSError, subprocess.CalledProcessError, subprocess.TimeoutExpired):
                continue

            label = "".join(output.upper().split())
            if len(label) == 1 and label in ALLOWED_OPTION_LABELS:
                return {
                    "left": left,
                    "top": top,
                    "width": width,
                    "height": height,
                    "label": label,
                    "psm": psm,
                    "polarity": polarity,
                }

    return None


def normalize_circled_option_markers(
    image_path: Path,
    tsv_path: Path,
    output_path: Path,
) -> dict[str, Any]:
    from PIL import Image, ImageOps

    if not image_path.is_file() or not tsv_path.is_file():
        raise ValueError("Imagem ou TSV não encontrado.")
    if not 100 <= image_path.stat().st_size <= 20 * 1024 * 1024:
        raise ValueError("Imagem fora do limite de tamanho.")

    with Image.open(image_path) as source:
        source.load()
        if (
            source.width < 300
            or source.height < 300
            or source.width * source.height > MAX_PAGE_PIXELS
        ):
            raise ValueError("Dimensões da imagem fora dos limites.")

        grayscale = ImageOps.grayscale(source)
        word_centers = read_word_centers(tsv_path, grayscale.width)
        anchors = marker_lane_anchors(word_centers, grayscale.width)
        candidate_lanes = [
            (anchor, find_marker_boxes(grayscale, anchor)) for anchor in anchors
        ]
        verified_lanes = [
            (anchor, boxes) for anchor, boxes in candidate_lanes if len(boxes) >= 3
        ]
        strongest_lanes = sorted(
            verified_lanes,
            key=lambda lane: (len(lane[1]), -lane[0]),
            reverse=True,
        )[:2]
        lanes = sorted(strongest_lanes, key=lambda lane: lane[0])
        boxes = [box for _, lane in lanes for box in lane]

        if len(boxes) < 4:
            return {
                "applied": False,
                "markerCount": 0,
                "recognizedMarkerCount": 0,
                "laneCount": 0,
                "markers": [],
                "reason": "insufficient_verified_marker_components",
            }

        with tempfile.TemporaryDirectory(
            prefix="editalradar-option-glyphs-"
        ) as temporary:
            scratch_dir = Path(temporary)
            markers = [
                marker
                for index, box in enumerate(boxes)
                if (
                    marker := recognize_marker_label(
                        grayscale,
                        box,
                        scratch_dir,
                        index,
                    )
                )
                is not None
            ]

        output = source.convert("RGB")
        for left, top, box_width, box_height in boxes:
            region = (
                max(0, left - 2),
                max(0, top - 2),
                min(source.width, left + box_width + 2),
                min(source.height, top + box_height + 2),
            )
            crop = output.crop(region)
            output.paste(ImageOps.invert(crop), region)

        output_path.parent.mkdir(parents=True, exist_ok=True)
        output.save(output_path, format="PNG", optimize=True)

    return {
        "applied": True,
        "markerCount": len(boxes),
        "recognizedMarkerCount": len(markers),
        "laneCount": len(lanes),
        "laneAnchors": [round(anchor, 1) for anchor, _ in lanes],
        "markers": markers,
        "reason": "repeated_circular_markers_verified_and_glyphs_read_individually",
    }


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Lê letras impressas nos marcadores circulares das alternativas."
    )
    parser.add_argument("--image", type=Path, required=True)
    parser.add_argument("--tsv", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    result = normalize_circled_option_markers(args.image, args.tsv, args.output)
    print(json.dumps(result, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as error:
        print(f"{type(error).__name__}: {error}", file=sys.stderr)
        raise SystemExit(1)
