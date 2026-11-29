"""Validate and split reviewed contest-only records into SFT or DPO datasets."""
import argparse, json
from collections import Counter, defaultdict
from pathlib import Path
from common import DatasetError, file_sha256, normalize_dpo, normalize_sft, read_jsonl, write_jsonl

def prepare(source, output_dir, method):
    rows = read_jsonl(source)
    groups, rejected, seen_ids, seen_content = defaultdict(list), [], set(), set()
    converter = normalize_dpo if method == "dpo" else normalize_sft
    for number, row in enumerate(rows, 1):
        record_id = str(row.get("pair_key") or row.get("example_key") or row.get("id") or f"line-{number}")
        try:
            item = converter(row)
            if not item["id"]:
                raise DatasetError("missing-record-id")
            if item["id"] in seen_ids:
                raise DatasetError("duplicate-record-id")
            prompt_payload = item["prompt"] if method == "dpo" else item["messages"][:-1]
            content = json.dumps(prompt_payload, ensure_ascii=False, sort_keys=True)
            if content in seen_content:
                raise DatasetError("duplicate-content")
            seen_ids.add(item["id"])
            seen_content.add(content)
            groups[item["dataset_split"]].append(item)
        except (DatasetError, TypeError, ValueError) as exc:
            rejected.append({"id": record_id, "line": number, "reason": str(exc)})
    output_dir = Path(output_dir)
    output_dir.mkdir(parents=True, exist_ok=True)
    prefix = "dpo" if method == "dpo" else "sft"
    filenames = {split: f"{prefix}-{split}.jsonl" for split in ("train","validation","test")}
    for split, filename in filenames.items():
        write_jsonl(output_dir / filename, groups.get(split, []))
    write_jsonl(output_dir / f"{prefix}-rejected.jsonl", rejected)
    counts = {split: len(groups.get(split, [])) for split in filenames}
    manifest = {
        "format_version": 1, "domain": "public-exams-br", "method": method,
        "input_sha256": file_sha256(source), "accepted": sum(counts.values()),
        "rejected": len(rejected), "counts_by_split": counts,
        "ready_for_training": counts["train"] >= 2 and counts["validation"] >= 1,
        "ready_for_promotion_evaluation": counts["test"] >= 1,
        "rejection_reasons": dict(Counter(reason for item in rejected for reason in item["reason"].split(", "))),
        "files": filenames,
    }
    (output_dir / f"{prefix}-manifest.json").write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    return manifest

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output-dir", type=Path, required=True)
    parser.add_argument("--method", choices=("sft","dpo"), default="sft")
    args = parser.parse_args()
    result = prepare(args.input, args.output_dir, args.method)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    if result["accepted"] == 0:
        raise SystemExit("Nenhum registro aprovado passou pela validação.")
    if not result["ready_for_training"]:
        raise SystemExit("São necessários ao menos 2 exemplos de treino e 1 de validação.")

if __name__ == "__main__":
    main()
