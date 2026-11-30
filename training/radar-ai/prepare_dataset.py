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


def validate_sft_training_data(data_dir):
    """Fail closed unless SFT files match a valid, exam-isolated manifest."""
    data_dir = Path(data_dir)
    manifest_path = data_dir / "sft-manifest.json"
    if not manifest_path.is_file():
        raise DatasetError("SFT bloqueado: manifesto sft-manifest.json não encontrado; execute prepare_dataset.py.")
    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as exc:
        raise DatasetError("SFT bloqueado: manifesto ausente ou inválido.") from exc
    if not isinstance(manifest, dict) or manifest.get("domain") != "public-exams-br" or manifest.get("method") != "sft":
        raise DatasetError("SFT bloqueado: domínio ou método do manifesto inválido.")
    if manifest.get("ready_for_training") is not True:
        raise DatasetError("SFT bloqueado: manifesto não liberou o treinamento.")
    counts, groups_by_split, files = (manifest.get("counts_by_split"),
                                      manifest.get("exam_groups_by_split"), manifest.get("files"))
    if not all(isinstance(value, dict) for value in (counts, groups_by_split, files)):
        raise DatasetError("SFT bloqueado: manifesto sem contagens, grupos ou arquivos válidos.")
    observed = {}
    for split in SPLITS:
        filename = f"sft-{split}.jsonl"
        if files.get(split) != filename:
            raise DatasetError(f"SFT bloqueado: arquivo inesperado para {split}.")
        path = data_dir / filename
        if not path.is_file():
            raise DatasetError(f"SFT bloqueado: arquivo {filename} ausente.")
        rows = read_jsonl(path)
        if counts.get(split) != len(rows):
            raise DatasetError(f"SFT bloqueado: contagem do split {split} diverge do manifesto.")
        declared = groups_by_split.get(split)
        if not isinstance(declared, list):
            raise DatasetError(f"SFT bloqueado: grupos do split {split} inválidos.")
        actual = set()
        for row in rows:
            key = row.get("exam_group_key")
            if not isinstance(key, str) or not key.strip():
                raise DatasetError(f"SFT bloqueado: registro sem exam_group_key no split {split}.")
            actual.add(key)
        if any(not isinstance(key, str) or not key.strip() for key in declared) or set(declared) != actual:
            raise DatasetError(f"SFT bloqueado: grupos do split {split} divergem do manifesto.")
        observed[split] = actual
    if counts["train"] < 2 or counts["validation"] < 1 or counts["test"] < 1:
        raise DatasetError("SFT bloqueado: exige 2 exemplos de treino, 1 de validação e 1 de teste.")
    if any(observed[a] & observed[b] for i, a in enumerate(SPLITS) for b in SPLITS[i + 1:]):
        raise DatasetError("SFT bloqueado: vazamento de concurso entre train, validation e test.")
    all_groups = set.union(*observed.values())
    if len(all_groups) < 3 or any(not observed[split] for split in SPLITS):
        raise DatasetError("SFT bloqueado: exige ao menos 3 concursos independentes, um por split.")
    if manifest.get("distinct_exam_groups") != len(all_groups):
        raise DatasetError("SFT bloqueado: total de concursos diverge do manifesto.")
    return manifest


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
