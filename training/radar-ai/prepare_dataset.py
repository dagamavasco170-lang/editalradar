"""Validate exam-group-safe SFT/DPO datasets for Radar AI."""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

from common import (
    DatasetError,
    file_sha256,
    normalize_dpo,
    normalize_sft,
    read_jsonl,
    write_jsonl,
)

SPLITS = ("train", "validation", "test")


def prepare(source, output_dir, method):
    rows = read_jsonl(source)
    groups = defaultdict(list)
    rejected = []
    seen_ids = set()
    seen_content = set()
    group_splits = {}
    group_conflicts = set()
    exam_groups_by_split = {split: set() for split in SPLITS}
    converter = normalize_dpo if method == "dpo" else normalize_sft

    for number, row in enumerate(rows, 1):
        record_id = str(
            row.get("pair_key") or row.get("example_key")
            or row.get("id") or f"line-{number}"
        )
        try:
            item = converter(row)
            if not item["id"]:
                raise DatasetError("missing-record-id")
            if item["id"] in seen_ids:
                raise DatasetError("duplicate-record-id")
            split = item["dataset_split"]
            prompt_payload = item["prompt"] if method == "dpo" else item["messages"][:-1]
            content = json.dumps(prompt_payload, ensure_ascii=False, sort_keys=True)
            if content in seen_content:
                raise DatasetError("duplicate-content")

            exam_group = item.get("exam_group_key") if method == "sft" else None
            if exam_group:
                prior_split = group_splits.get(exam_group)
                if prior_split and prior_split != split:
                    group_conflicts.add(exam_group)
                group_splits[exam_group] = split
                exam_groups_by_split[split].add(exam_group)

            seen_ids.add(item["id"])
            seen_content.add(content)
            groups[split].append(item)
        except (DatasetError, TypeError, ValueError) as exc:
            rejected.append({"id": record_id, "line": number, "reason": str(exc)})

    if group_conflicts:
        raise DatasetError(
            "Vazamento entre concursos: o mesmo exam_group_key aparece em mais de uma divisão: "
            + ", ".join(sorted(group_conflicts)[:10])
        )

    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    prefix = "dpo" if method == "dpo" else "sft"
    filenames = {split: f"{prefix}-{split}.jsonl" for split in SPLITS}
    for split, filename in filenames.items():
        write_jsonl(output_dir / filename, groups.get(split, []))
    write_jsonl(output_dir / f"{prefix}-rejected.jsonl", rejected)

    counts = {split: len(groups.get(split, [])) for split in filenames}
    group_counts = {split: len(exam_groups_by_split[split]) for split in SPLITS}
    distinct_groups = len(group_splits)

    enough_independent_exams = method != "sft" or (
        distinct_groups >= 3
        and group_counts["train"] >= 1
        and group_counts["validation"] >= 1
        and group_counts["test"] >= 1
    )
    ready_for_training = (
        counts["train"] >= 2
        and counts["validation"] >= 1
        and enough_independent_exams
    )
    ready_for_promotion = (
        ready_for_training
        and counts["test"] >= 30
        and (method != "sft" or group_counts["test"] >= 1)
    )

    manifest = {
        "format_version": 2,
        "domain": "public-exams-br",
        "method": method,
        "input_sha256": file_sha256(source),
        "accepted": sum(counts.values()),
        "rejected": len(rejected),
        "counts_by_split": counts,
        "distinct_exam_groups": distinct_groups,
        "exam_groups_by_split": {
            split: sorted(exam_groups_by_split[split]) for split in SPLITS
        },
        "ready_for_training": ready_for_training,
        "ready_for_promotion_evaluation": ready_for_promotion,
        "rejection_reasons": dict(
            Counter(
                reason
                for item in rejected
                for reason in item["reason"].split(", ")
            )
        ),
        "files": filenames,
    }
    (output_dir / f"{prefix}-manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2) + "\n",
        encoding="utf-8",
    )
    return manifest


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--method", choices=("sft", "dpo"), default="sft")
    args = parser.parse_args()
    result = prepare(args.input, args.output_dir, args.method)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if result["accepted"] == 0:
        raise SystemExit("Nenhum registro aprovado passou pela validação.")
    if not result["ready_for_training"]:
        if args.method == "sft":
            raise SystemExit(
                "SFT bloqueado: são necessários 2 exemplos de treino, 1 de validação "
                "e pelo menos 3 concursos independentes divididos por concurso."
            )
        raise SystemExit("Treinamento exige ao menos 2 exemplos de treino e 1 de validação.")


if __name__ == "__main__":
    main()
