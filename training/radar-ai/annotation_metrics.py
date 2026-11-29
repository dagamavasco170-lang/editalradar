"""Validate expert annotations and report stratified human-review metrics."""
import argparse
import json
from collections import Counter, defaultdict
from pathlib import Path

DIMENSIONS = ("factual_accuracy", "currency", "grounding", "solution", "distractor_analysis", "pedagogical_quality", "calibration", "syllabus_alignment")
DECISIONS = {"approved", "quarantine", "rejected"}
ANSWER_KEY_STATUSES = {"official_final", "official_provisional", "annulled", "disputed", "not_applicable"}
STRATA = ("exam_board", "discipline", "topic", "difficulty")


class AnnotationError(ValueError):
    pass


def _scores(value, where):
    if not isinstance(value, dict):
        raise AnnotationError(f"{where}: scores deve ser objeto")
    missing, extra = sorted(set(DIMENSIONS) - set(value)), sorted(set(value) - set(DIMENSIONS))
    if missing or extra:
        raise AnnotationError(f"{where}: dimensões inválidas; ausentes={missing}, extras={extra}")
    for key in DIMENSIONS:
        score = value[key]
        if isinstance(score, bool) or not isinstance(score, int) or not 1 <= score <= 4:
            raise AnnotationError(f"{where}: {key} deve ser inteiro de 1 a 4")
    return value


def validate_annotation(annotation):
    if not isinstance(annotation, dict):
        raise AnnotationError("annotation ausente ou não é objeto")
    if annotation.get("schema_version") != "1.0":
        raise AnnotationError("schema_version deve ser 1.0")
    if annotation.get("answer_key_status") not in ANSWER_KEY_STATUSES:
        raise AnnotationError("answer_key_status inválido")
    if annotation.get("decision") not in DECISIONS:
        raise AnnotationError("decision inválida")
    if annotation.get("answer_key_status") in {"annulled", "disputed"} and annotation.get("decision") == "approved":
        raise AnnotationError("questão anulada ou gabarito disputado não pode ser aprovado")
    final_scores = _scores(annotation.get("scores"), "annotation")
    reviewers = annotation.get("reviewers")
    if not isinstance(reviewers, list) or len(reviewers) != 2:
        raise AnnotationError("são exigidos exatamente dois revisores independentes")
    ids, reviewer_scores, reviewer_decisions = [], [], []
    for index, reviewer in enumerate(reviewers):
        if not isinstance(reviewer, dict) or not isinstance(reviewer.get("reviewer_id"), str) or not reviewer["reviewer_id"].strip():
            raise AnnotationError(f"reviewers[{index}]: reviewer_id obrigatório")
        ids.append(reviewer["reviewer_id"].strip())
        reviewer_scores.append(_scores(reviewer.get("scores"), f"reviewers[{index}]"))
        if reviewer.get("decision") not in DECISIONS:
            raise AnnotationError(f"reviewers[{index}]: decision inválida")
        reviewer_decisions.append(reviewer["decision"])
    if ids[0] == ids[1]:
        raise AnnotationError("os dois revisores devem ter IDs distintos")

    adjudication = annotation.get("adjudication")
    disagreement = reviewer_decisions[0] != reviewer_decisions[1] or any(
        reviewer_scores[0][key] != reviewer_scores[1][key] for key in DIMENSIONS
    )
    if disagreement and not isinstance(adjudication, dict):
        raise AnnotationError("divergência entre revisores exige adjudication")
    if adjudication is not None:
        if not isinstance(adjudication, dict):
            raise AnnotationError("adjudication deve ser objeto")
        adjudicator = adjudication.get("reviewer_id")
        if not isinstance(adjudicator, str) or not adjudicator.strip() or adjudicator in ids:
            raise AnnotationError("adjudicador deve ter ID distinto dos dois revisores")
        if adjudication.get("decision") not in DECISIONS:
            raise AnnotationError("adjudication.decision inválida")
        adjudicated_scores = _scores(adjudication.get("scores"), "adjudication")
        if annotation["decision"] != adjudication["decision"] or final_scores != adjudicated_scores:
            raise AnnotationError("resultado final deve corresponder à adjudicação")
        if not isinstance(adjudication.get("justification"), str) or len(adjudication["justification"].strip()) < 20:
            raise AnnotationError("adjudication.justification deve explicar a decisão")
    elif annotation["decision"] != reviewer_decisions[0] or final_scores != reviewer_scores[0]:
        raise AnnotationError("sem divergência, resultado final deve corresponder aos dois pareceres")
    if not isinstance(annotation.get("reviewed_at"), str) or not annotation["reviewed_at"].strip():
        raise AnnotationError("reviewed_at obrigatório")
    refs = annotation.get("evidence_refs")
    if not isinstance(refs, list) or not refs:
        raise AnnotationError("evidence_refs deve conter ao menos uma fonte")
    for ref in refs:
        if (not isinstance(ref, dict) or not isinstance(ref.get("title"), str)
                or not ref["title"].strip() or not isinstance(ref.get("url"), str)
                or not ref["url"].startswith("https://")):
            raise AnnotationError("cada evidence_ref deve conter título e URL HTTPS")
    return True


def _summarize(rows):
    decisions = Counter(row["annotation"]["decision"] for row in rows)
    dimensions = {}
    for key in DIMENSIONS:
        values = [row["annotation"]["scores"][key] for row in rows]
        dimensions[key] = {
            "mean_score_1_to_4": round(sum(values) / len(values), 4) if values else None,
            "counts_by_score": {str(score): values.count(score) for score in range(1, 5)},
        }
    agreement = {}
    for key in (*DIMENSIONS, "decision"):
        if not rows:
            agreement[key] = None
        elif key == "decision":
            agreement[key] = round(sum(
                row["annotation"]["reviewers"][0]["decision"] == row["annotation"]["reviewers"][1]["decision"]
                for row in rows
            ) / len(rows), 4)
        else:
            agreement[key] = round(sum(
                row["annotation"]["reviewers"][0]["scores"][key] == row["annotation"]["reviewers"][1]["scores"][key]
                for row in rows
            ) / len(rows), 4)
    return {
        "cases": len(rows),
        "decisions": {key: decisions.get(key, 0) for key in sorted(DECISIONS)},
        "approval_share": round(decisions.get("approved", 0) / len(rows), 4) if rows else None,
        "dimensions": dimensions,
        "reviewer_exact_agreement": agreement,
    }


def build_report(rows):
    valid, rejected = [], []
    for index, row in enumerate(rows, 1):
        try:
            if not isinstance(row, dict):
                raise AnnotationError("registro deve ser objeto")
            validate_annotation(row.get("annotation"))
            valid.append(row)
        except AnnotationError as exc:
            rejected.append({"line": index, "id": row.get("id") if isinstance(row, dict) else None, "reason": str(exc)})
    hashes = {row.get("test_set_sha256") for row in valid if row.get("test_set_sha256")}
    labels = {row.get("label") for row in valid if row.get("label")}
    report = {
        "schema_version": "1.0",
        "test_set_sha256": next(iter(hashes)) if len(hashes) == 1 else None,
        "test_set_hash_consistent": len(hashes) == 1 and all(row.get("test_set_sha256") for row in valid),
        "evaluation_label": next(iter(labels)) if len(labels) == 1 else None,
        "evaluation_label_consistent": len(labels) == 1 and all(row.get("label") for row in valid),

        "domain": "public-exams-br",
        "metric_interpretation": "Notas ordinais de revisão humana (1-4), concordância e proporção de decisões aprovadas. Não são acurácia automática do modelo nem evidência de ganho de aprendizagem.",
        "accepted": len(valid), "rejected": len(rejected), "overall": _summarize(valid),
        "by_dimension": {}, "rejected_records": rejected,
    }
    for dimension in STRATA:
        groups = defaultdict(list)
        for row in valid:
            metadata = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
            value = row.get(dimension) or metadata.get(dimension) or "Não classificada"
            groups[str(value)].append(row)
        report["by_dimension"][dimension] = {
            name: _summarize(group) for name, group in sorted(groups.items(), key=lambda item: item[0].casefold())
        }
    return report


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True, help="JSONL da fila revisada, com annotation em cada linha")
    parser.add_argument("--output", type=Path, required=True, help="Relatório JSON agregado")
    args = parser.parse_args()
    rows = []
    with args.input.open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            try:
                rows.append(json.loads(line))
            except json.JSONDecodeError as exc:
                raise SystemExit(f"Linha {number}: JSON inválido: {exc}") from exc
    report = build_report(rows)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(report, ensure_ascii=False, indent=2) + chr(10), encoding="utf-8")
    print(json.dumps({key: report[key] for key in ("accepted", "rejected", "overall")}, ensure_ascii=False, indent=2))
    if report["accepted"] == 0:
        raise SystemExit("Nenhuma anotação válida; relatório não pode ser usado para avaliação.")


if __name__ == "__main__":
    main()
