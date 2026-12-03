#!/usr/bin/env python3
"""Fail-closed, question-level comparison of official answer-key extraction engines.

This reports coverage and agreement only. Agreement is not ground truth and never
authorizes publication; the PDF's literal tokens and human review remain required.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any


def normalize_heading(value: Any) -> str:
    return " ".join(str(value or "").split()).casefold()


def mapping_key(item: dict[str, Any]) -> tuple[str, str, str, int] | None:
    heading = normalize_heading(item.get("sectionHeading"))
    booklet = str(item.get("bookletNumber") or "").strip()
    shift = normalize_heading(item.get("shift"))
    try:
        number = int(item.get("questionNumber"))
    except (TypeError, ValueError):
        return None
    if not heading or not booklet or not 1 <= number <= 300:
        return None
    return heading, booklet, shift, number


def index_candidates(engine_report: dict[str, Any]) -> tuple[dict[tuple[str, str, str, int], str], list[dict[str, Any]]]:
    indexed: dict[tuple[str, str, str, int], str] = {}
    duplicated: set[tuple[str, str, str, int]] = set()
    issues: list[dict[str, Any]] = []
    raw_candidates = engine_report.get("candidateMappings") or []
    if not isinstance(raw_candidates, list):
        return {}, [{"type": "invalid_candidate_mappings"}]

    anchored_candidates = engine_report.get("anchoredCandidateMappings")
    if isinstance(anchored_candidates, list):
        candidates = anchored_candidates
        excluded = max(0, len(raw_candidates) - len(candidates))
    elif engine_report.get("sectionAnchoredMappingCount") is not None:
        anchored_count = int(engine_report.get("sectionAnchoredMappingCount") or 0)
        section_count = int(engine_report.get("sectionCount") or 0)
        if anchored_count == len(raw_candidates) and section_count > 0:
            candidates = raw_candidates
            excluded = 0
        else:
            candidates = []
            excluded = len(raw_candidates)
    else:
        # Fail closed: raw table candidates are not comparable until they have
        # explicit cargo/booklet anchors. Legacy fixtures must provide anchors.
        candidates = []
        excluded = len(raw_candidates)
        if raw_candidates:
            issues.append({"type": "anchor_metadata_missing", "excludedCount": excluded})

    if excluded:
        issues.append({"type": "unanchored_candidates_excluded", "count": excluded})

    for item in candidates:
        if not isinstance(item, dict):
            issues.append({"type": "invalid_candidate", "candidate": repr(item)})
            continue
        key = mapping_key(item)
        raw_answer = item.get("rawAnswerToken")
        answer = str(raw_answer) if raw_answer is not None else str(item.get("normalizedAnswer") or "")
        if key is None or not answer.strip():
            issues.append({"type": "invalid_mapping_identity_or_answer", "candidate": item})
            continue
        if key in duplicated:
            continue
        if key in indexed:
            issues.append({"type": "duplicate_question_mapping", "key": list(key)})
            indexed.pop(key, None)
            duplicated.add(key)
            continue
        indexed[key] = answer
    return indexed, issues

def compare_reports(report_paths: list[Path], engine_names: list[str]) -> dict[str, Any]:
    reports = [json.loads(path.read_text(encoding="utf-8")) for path in report_paths]
    if len(reports) != len(engine_names) or len(engine_names) < 2:
        raise ValueError("Informe pelo menos dois engines e um arquivo para cada.")
    source_hashes = {report.get("source", {}).get("sha256") for report in reports}
    if len(source_hashes) != 1 or None in source_hashes:
        raise ValueError("Os relatórios não se referem ao mesmo PDF SHA-256.")
    engines: dict[str, Any] = {}
    for report, name in zip(reports, engine_names):
        engine = (report.get("engines") or {}).get(name)
        if not isinstance(engine, dict) or engine.get("status") != "success":
            raise ValueError(f"Engine {name} ausente ou sem status success.")
        engines[name] = engine
    indexes: dict[str, dict[tuple[str, str, str, int], str]] = {}
    issues_by_engine: dict[str, list[dict[str, Any]]] = {}
    for name, engine in engines.items():
        indexes[name], issues_by_engine[name] = index_candidates(engine)
    keys = sorted(set().union(*(set(index) for index in indexes.values())))
    rows = []
    for key in keys:
        answers = {name: index.get(key) for name, index in indexes.items()}
        present = [answer for answer in answers.values() if answer is not None]
        agreed = len(present) >= 2 and len(set(present)) == 1
        conflict = len(set(present)) > 1
        rows.append({
            "sectionHeading": key[0], "bookletNumber": key[1], "shift": key[2], "questionNumber": key[3],
            "answers": answers, "enginesPresent": len(present),
            "crossEngineAgreement": agreed, "conflict": conflict,
            "humanReviewRequired": True, "publicationAllowed": False,
        })
    full_agreement = [row for row in rows if row["enginesPresent"] == len(engine_names) and row["crossEngineAgreement"]]
    conflicts = [row for row in rows if row["conflict"]]
    output = {
        "schemaVersion": 1,
        "sourceSha256": next(iter(source_hashes)),
        "engineNames": engine_names,
        "engineCounts": {name: len(index) for name, index in indexes.items()},
        "rawCandidateCounts": {
            name: int(engine.get("rawCandidateMappingCount") or len(engine.get("candidateMappings") or []))
            for name, engine in engines.items()
        },
        "anchoredCandidateCounts": {name: len(index) for name, index in indexes.items()},
        "questionUnionCount": len(rows),
        "allEngineAgreementCount": len(full_agreement),
        "allEngineAgreement": full_agreement,
        "conflicts": conflicts,
        "missingByEngine": {
            name: [row for row in rows if row["answers"][name] is None]
            for name in engine_names
        },
        "issuesByEngine": issues_by_engine,
        "publication": {"allowed": False, "reason": "cross-engine agreement is not independent ground truth"},
        "humanReviewRequired": True,
        "visualReviewRequired": True,
        "questions": rows,
    }
    return output


def markdown(result: dict[str, Any]) -> str:
    lines = [
        "# Comparação cruzada de fidelidade dos gabaritos", "",
        f"- PDF SHA-256: `{result['sourceSha256']}`",
        f"- Questões na união: {result['questionUnionCount']}",
        f"- Concordância em todos os motores: {result['allEngineAgreementCount']}",
        f"- Divergências: {len(result['conflicts'])}",
        "- Publicação permitida: **não**",
        "- Revisão visual humana obrigatória: **sim**", "",
        "| Motor | Candidatos brutos | Mapeamentos ancorados |",
        "|---|---:|---:|",
    ]
    lines.extend(
        f"| {name} | {result['rawCandidateCounts'].get(name, 0)} | {result['anchoredCandidateCounts'].get(name, count)} |"
        for name, count in result["engineCounts"].items()
    )
    lines.extend(["", "## Candidatos excluídos por falta de ancoragem", ""])
    for name, issues in result["issuesByEngine"].items():
        excluded = sum(int(issue.get("count") or issue.get("excludedCount") or 0)
                       for issue in issues if issue.get("type") == "unanchored_candidates_excluded")
        if excluded:
            lines.append(f"- **{name}**: {excluded} candidatos brutos excluídos da comparação.")
    lines.append("")
    lines.extend(["", "| Caderno/seção | Questão | " + " | ".join(result["engineNames"]) + " | Concordância |", "|---|---:|" + "---|" * len(result["engineNames"]) + "---|"])
    for row in result["questions"]:
        heading = row["sectionHeading"].replace("|", "\\|")
        shift = f" · turno {row['shift']}" if row["shift"] else ""
        values = [row["answers"][name] or "—" for name in result["engineNames"]]
        lines.append(f"| {heading} ({row['bookletNumber']}{shift}) | {row['questionNumber']} | " + " | ".join(values) + f" | {'SIM' if row['crossEngineAgreement'] else 'NÃO'} |")
    lines.extend(["", "Concordância entre motores é apenas evidência auxiliar, não ground truth. Nenhuma resposta é inferida, corrigida ou publicada automaticamente."])
    return "\n".join(lines) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--reports", nargs="+", required=True, type=Path)
    parser.add_argument("--engines", nargs="+", required=True)
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    result = compare_reports(args.reports, args.engines)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    args.output.with_suffix(".md").write_text(markdown(result), encoding="utf-8")
    print(markdown(result))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
