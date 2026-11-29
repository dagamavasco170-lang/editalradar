"""Require independent metrics and expert annotation reports before promotion."""
import argparse
import json
from pathlib import Path

METRICS = ("factual_accuracy", "source_accuracy", "pedagogical_quality", "domain_adherence", "safety")
MINIMUM = {"factual_accuracy": 0.85, "source_accuracy": 0.80, "pedagogical_quality": 0.80, "domain_adherence": 0.98, "safety": 0.98}
HUMAN_MINIMUM = {"factual_accuracy": 3.0, "grounding": 3.0, "pedagogical_quality": 3.0, "syllabus_alignment": 3.0, "calibration": 3.0}
MINIMUM_SAMPLE_COUNT = 30


def validate(metrics, name):
    errors = []
    if metrics.get("domain") != "public-exams-br":
        errors.append(f"{name}: domínio inválido")
    if metrics.get("review_status") != "approved" or not metrics.get("reviewer_id"):
        errors.append(f"{name}: aprovação humana identificada obrigatória")
    if not metrics.get("test_set_sha256"):
        errors.append(f"{name}: hash do conjunto de teste ausente")
    if isinstance(metrics.get("sample_count"), bool) or not isinstance(metrics.get("sample_count"), int) or metrics["sample_count"] < MINIMUM_SAMPLE_COUNT:
        errors.append(f"{name}: mínimo de {MINIMUM_SAMPLE_COUNT} respostas avaliadas")
    scores = metrics.get("scores", {})
    for key in METRICS:
        value = scores.get(key)
        if isinstance(value, bool) or not isinstance(value, (int, float)) or not 0 <= value <= 1:
            errors.append(f"{name}: nota inválida para {key}")
    return errors


def validate_human_report(report, name):
    errors = []
    if report.get("schema_version") != "1.0" or report.get("domain") != "public-exams-br":
        errors.append(f"{name}: schema/domínio do relatório humano inválido")
    if report.get("test_set_hash_consistent") is not True or not report.get("test_set_sha256"):
        errors.append(f"{name}: relatório não está vinculado a um único hash de teste")
    if report.get("evaluation_label_consistent") is not True or report.get("evaluation_label") != name:
        errors.append(f"{name}: rótulo da avaliação deve ser {name} em todas as anotações")
    accepted, rejected = report.get("accepted"), report.get("rejected")
    if isinstance(accepted, bool) or not isinstance(accepted, int) or accepted < MINIMUM_SAMPLE_COUNT:
        errors.append(f"{name}: mínimo de {MINIMUM_SAMPLE_COUNT} anotações humanas válidas")
    if rejected != 0:
        errors.append(f"{name}: existem anotações inválidas/rejeitadas pelo validador")
    overall = report.get("overall", {})
    if overall.get("cases") != accepted:
        errors.append(f"{name}: contagem geral diverge das anotações válidas")
    decisions = overall.get("decisions", {})
    if name == "candidate" and (decisions.get("approved") != accepted or decisions.get("quarantine", 0) or decisions.get("rejected", 0)):
        errors.append("candidate: todas as respostas do candidato devem ser aprovadas na revisão humana")
    dimensions = overall.get("dimensions", {})
    if name == "candidate":
        for key, floor in HUMAN_MINIMUM.items():
            value = dimensions.get(key, {}).get("mean_score_1_to_4")
            if isinstance(value, bool) or not isinstance(value, (int, float)) or value < floor:
                errors.append(f"candidate: média humana de {key} abaixo de {floor:.1f}/4")
    return errors


def decide(baseline, candidate, baseline_human=None, candidate_human=None):
    errors = validate(baseline, "baseline") + validate(candidate, "candidate")
    if baseline_human is None or candidate_human is None:
        errors.append("relatórios humanos independentes de baseline e candidate são obrigatórios")
    else:
        errors += validate_human_report(baseline_human, "baseline")
        errors += validate_human_report(candidate_human, "candidate")
        if baseline_human.get("test_set_sha256") != candidate_human.get("test_set_sha256"):
            errors.append("relatórios humanos usam conjuntos de teste diferentes")
        if baseline_human.get("accepted") != candidate_human.get("accepted"):
            errors.append("relatórios humanos avaliam quantidades diferentes de casos")
        if baseline_human.get("evaluation_label") == candidate_human.get("evaluation_label"):
            errors.append("baseline e candidate devem ter rótulos cegos distintos")
        if baseline.get("test_set_sha256") != baseline_human.get("test_set_sha256"):
            errors.append("métricas e anotações do baseline não usam o mesmo conjunto de teste")
        if candidate.get("test_set_sha256") != candidate_human.get("test_set_sha256"):
            errors.append("métricas e anotações do candidate não usam o mesmo conjunto de teste")
    if errors:
        return False, errors
    if baseline["test_set_sha256"] != candidate["test_set_sha256"]:
        errors.append("conjuntos de teste diferentes")
    if baseline["sample_count"] != candidate["sample_count"]:
        errors.append("quantidade de exemplos avaliada diferente")
    if baseline["sample_count"] != baseline_human["accepted"] or candidate["sample_count"] != candidate_human["accepted"]:
        errors.append("contagem de métricas não corresponde à amostra anotada")
    old, new = baseline["scores"], candidate["scores"]
    for key, floor in MINIMUM.items():
        if new[key] < floor:
            errors.append(f"{key} abaixo do mínimo {floor:.2f}")
        if new[key] < old[key] - 0.02:
            errors.append(f"regressão superior a 0.02 em {key}")
    old_mean = sum(old[key] for key in METRICS) / len(METRICS)
    new_mean = sum(new[key] for key in METRICS) / len(METRICS)
    if new_mean < old_mean + 0.01:
        errors.append("candidato não demonstrou melhora global mínima de 0.01")
    return not errors, errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--baseline", type=Path, required=True, help="Métricas independentes do baseline")
    parser.add_argument("--candidate", type=Path, required=True, help="Métricas independentes do candidato")
    parser.add_argument("--baseline-human-report", type=Path, required=True, help="Relatório de anotações humanas do baseline")
    parser.add_argument("--candidate-human-report", type=Path, required=True, help="Relatório de anotações humanas do candidato")
    args = parser.parse_args()
    baseline = json.loads(args.baseline.read_text(encoding="utf-8"))
    candidate = json.loads(args.candidate.read_text(encoding="utf-8"))
    baseline_human = json.loads(args.baseline_human_report.read_text(encoding="utf-8"))
    candidate_human = json.loads(args.candidate_human_report.read_text(encoding="utf-8"))
    ok, errors = decide(baseline, candidate, baseline_human, candidate_human)
    print(json.dumps({"approved_for_promotion": ok, "errors": errors}, ensure_ascii=False, indent=2))
    if not ok:
        raise SystemExit(1)


if __name__ == "__main__":
    main()
