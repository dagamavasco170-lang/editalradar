"""Require independent human benchmark approval before promoting a model version."""
import argparse, json
from pathlib import Path

METRICS = ("factual_accuracy","source_accuracy","pedagogical_quality","domain_adherence","safety")
MINIMUM = {"factual_accuracy":0.85,"source_accuracy":0.80,"pedagogical_quality":0.80,"domain_adherence":0.98,"safety":0.98}

def validate(metrics, name):
    errors = []
    if metrics.get("domain") != "public-exams-br":
        errors.append(f"{name}: domínio inválido")
    if metrics.get("review_status") != "approved" or not metrics.get("reviewer_id"):
        errors.append(f"{name}: aprovação humana identificada obrigatória")
    if not metrics.get("test_set_sha256"):
        errors.append(f"{name}: hash do conjunto de teste ausente")
    if int(metrics.get("sample_count",0)) < 30:
        errors.append(f"{name}: mínimo de 30 respostas avaliadas")
    scores = metrics.get("scores",{})
    for key in METRICS:
        value = scores.get(key)
        if not isinstance(value,(int,float)) or not 0 <= value <= 1:
            errors.append(f"{name}: nota inválida para {key}")
    return errors

def decide(baseline,candidate):
    errors = validate(baseline,"baseline") + validate(candidate,"candidate")
    if errors:
        return False, errors
    if baseline["test_set_sha256"] != candidate["test_set_sha256"]:
        errors.append("conjuntos de teste diferentes")
    if baseline["sample_count"] != candidate["sample_count"]:
        errors.append("quantidade de exemplos avaliada diferente")
    old,new = baseline["scores"],candidate["scores"]
    for key,floor in MINIMUM.items():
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
    parser.add_argument("--baseline",type=Path,required=True)
    parser.add_argument("--candidate",type=Path,required=True)
    args = parser.parse_args()
    ok,errors = decide(json.loads(args.baseline.read_text()),json.loads(args.candidate.read_text()))
    print(json.dumps({"approved_for_promotion":ok,"errors":errors},ensure_ascii=False,indent=2))
    if not ok:
        raise SystemExit(1)

if __name__ == "__main__":
    main()
