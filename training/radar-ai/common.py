"""Shared schema and governance checks for contest-only Radar AI training."""
from __future__ import annotations
import hashlib, json, re
from pathlib import Path

DOMAIN = "public-exams-br"
MODEL_ID = "Qwen/Qwen3-0.6B"
TASKS = {"tutor-explanation","question-analysis","error-diagnosis","question-generation","study-planning","spacing-repair","source-validation","evidence-evaluation","belief-revision","failure-analysis"}
EXAM_CONTEXTS = {"public-exam","exam-board","public-notice","exam-question","exam-syllabus","study-preparation","exam-relevant-legislation","exam-current-affairs","public-career"}
RIGHTS = {"authorized","permission_granted","public_domain","official_publication","cc_by","cc_by_sa"}
TRAINING_RIGHTS_BASES = {"own_content","written_permission","official_publication","public_domain","cc_by","cc_by_sa"}
SPLITS = {"train","validation","test"}
SYSTEM_PROMPT = (
    "Você é a Radar AI, tutora especializada exclusivamente em concursos públicos brasileiros. "
    "Ajude com editais, cargos, bancas, provas, disciplinas, questões, legislação pertinente, revisão e planejamento. "
    "Responda em português do Brasil. Não invente leis, artigos, gabaritos, datas ou fontes. Diferencie fatos de interpretação. "
    "Para informação sujeita a mudança, use fonte oficial atualizada. Para assunto sem relação com concursos, "
    "explique educadamente seu escopo e redirecione a dúvida."
)
EMAIL = re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b")
CPF = re.compile(r"\b\d{3}[.]?\d{3}[.]?\d{3}[-]?\d{2}\b")
PHONE = re.compile(r"(?<!\d)(?:\+?55\s*)?(?:\(?\d{2}\)?\s*)?9?\d{4}[- ]?\d{4}(?!\d)")

class DatasetError(ValueError):
    pass

def field(row, snake, camel=None, default=None):
    if snake in row:
        return row[snake]
    return row.get(camel, default) if camel else default

def read_jsonl(path):
    rows = []
    with Path(path).open(encoding="utf-8") as handle:
        for number, line in enumerate(handle, 1):
            if not line.strip():
                continue
            try:
                value = json.loads(line)
            except json.JSONDecodeError as exc:
                raise DatasetError(f"{path}:{number}: JSON inválido: {exc}") from exc
            if not isinstance(value, dict):
                raise DatasetError(f"{path}:{number}: cada registro deve ser um objeto")
            rows.append(value)
    return rows

def write_jsonl(path, rows):
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", encoding="utf-8") as handle:
        for row in rows:
            handle.write(json.dumps(row, ensure_ascii=False, sort_keys=True) + "\n")

def file_sha256(path):
    digest = hashlib.sha256()
    with Path(path).open("rb") as handle:
        for chunk in iter(lambda: handle.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()

def contains_personal_data(value):
    text = json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)
    return bool(EMAIL.search(text) or CPF.search(text) or PHONE.search(text))

def get_references(row):
    value = field(row, "references_json", "references", [])
    return value if isinstance(value, list) else []

def validate_record(row, allow_automated=False):
    errors = []
    if row.get("domain") != DOMAIN:
        errors.append("outside-radar-domain")
    if field(row, "exam_context", "examContext") not in EXAM_CONTEXTS:
        errors.append("unsupported-exam-context")
    if row.get("task") not in TASKS:
        errors.append("unsupported-task")

    review_status = field(row, "review_status", "reviewStatus")
    curation_method = field(row, "curation_method", "curationMethod")
    authorization_id = field(row, "authorization_id", "authorizationId")
    automated = (
        allow_automated
        and review_status == "auto_approved"
        and curation_method == "automated_quality_gate"
        and bool(authorization_id)
    )
    if review_status != "approved" and not automated:
        errors.append("not-approved-by-allowed-curation-path")

    if field(row, "rights_status", "rightsStatus") not in RIGHTS:
        errors.append("rights-not-cleared")
    if field(row, "training_rights_basis", "trainingRightsBasis") not in TRAINING_RIGHTS_BASES:
        errors.append("training-rights-basis-missing")
    proof = field(row, "training_rights_proof_url", "trainingRightsProofUrl")
    if not isinstance(proof, str) or not proof.lower().startswith("https://"):
        errors.append("training-rights-proof-missing")
    note = field(row, "training_rights_note", "trainingRightsNote")
    if not isinstance(note, str) or len(note.strip()) < 20:
        errors.append("training-rights-note-missing")

    checked_by = field(row, "training_rights_checked_by", "trainingRightsCheckedBy")
    checked_at = field(row, "training_rights_checked_at", "trainingRightsCheckedAt")
    reviewer = field(row, "reviewed_by", "reviewedBy")
    reviewed_at = field(row, "reviewed_at", "reviewedAt")
    if not checked_at or not reviewed_at:
        errors.append("training-review-timestamp-missing")
    if automated:
        if checked_by or reviewer:
            errors.append("automated-curation-must-not-claim-human-review")
    elif not checked_by or not reviewer:
        errors.append("human-review-audit-missing")

    if field(row, "dataset_split", "datasetSplit", "train") not in SPLITS:
        errors.append("invalid-dataset-split")
    refs = get_references(row)
    if not refs:
        errors.append("missing-references")
    elif any(not isinstance(ref, dict) or not isinstance(ref.get("title"), str)
             or not isinstance(ref.get("url"), str) or not ref["url"].lower().startswith("https://")
             for ref in refs):
        errors.append("invalid-reference")
    metadata = row.get("metadata") if isinstance(row.get("metadata"), dict) else {}
    if allow_automated and metadata.get("source_origin") == "exam_import":
        exam_group = metadata.get("exam_group_key")
        if not isinstance(exam_group, str) or not exam_group.strip():
            errors.append("missing-exam-group-key")
    if contains_personal_data({key: row.get(key) for key in ("input", "target", "prompt", "chosen", "rejected")}):
        errors.append("possible-personal-data")
    return errors

def build_messages(row):
    value = row.get("input", {})
    messages = []
    if isinstance(value, dict) and isinstance(value.get("messages"), list):
        for item in value["messages"]:
            if not isinstance(item, dict) or item.get("role") not in {"user", "assistant"}:
                raise DatasetError("input.messages contém papel inválido")
            if not isinstance(item.get("content"), str) or not item["content"].strip():
                raise DatasetError("input.messages contém conteúdo vazio")
            messages.append({"role": item["role"], "content": item["content"].strip()})
    else:
        prompt = value if isinstance(value, str) else None
        if isinstance(value, dict):
            prompt = value.get("prompt") or value.get("question") or value.get("enunciado")
            if not isinstance(prompt, str) or not prompt.strip():
                prompt = "Contexto de concurso público brasileiro: " + json.dumps(value, ensure_ascii=False, sort_keys=True)
        if not isinstance(prompt, str) or not prompt.strip():
            raise DatasetError("input precisa conter prompt, question, enunciado ou messages")
        messages = [{"role": "user", "content": prompt.strip()}]
    if not messages or messages[-1]["role"] != "user":
        raise DatasetError("histórico de entrada deve terminar com mensagem do usuário")
    return [{"role": "system", "content": SYSTEM_PROMPT}, *messages]

def normalize_sft(row):
    errors = validate_record(row, allow_automated=True)
    target = row.get("target")
    if not isinstance(target, str) or len(target.strip()) < 20:
        errors.append("target-too-short")
    rubric = row.get("rubric")
    if not isinstance(rubric, list) or not any(isinstance(item, str) and item.strip() for item in rubric):
        errors.append("missing-rubric")
    if errors:
        raise DatasetError(", ".join(sorted(set(errors))))
    messages = build_messages(row)
    messages.append({"role": "assistant", "content": target.strip()})
    return {
        "id": str(row.get("example_key") or row.get("id") or ""),
        "domain": DOMAIN,
        "exam_context": field(row, "exam_context", "examContext"),
        "task": row["task"],
        "messages": messages,
        "rubric": rubric,
        "references": get_references(row),
        "dataset_split": field(row, "dataset_split", "datasetSplit", "train"),
        "exam_group_key": (
            (row.get("metadata") or {}).get("exam_group_key")
            if isinstance(row.get("metadata"), dict) else None
        ),
        "metadata": row.get("metadata", {}) if isinstance(row.get("metadata"), dict) else {},
    }

def normalize_dpo(row):
    errors = validate_record(row)
    chosen, rejected = row.get("chosen"), row.get("rejected")
    if not isinstance(chosen, str) or len(chosen.strip()) < 20:
        errors.append("chosen-too-short")
    if not isinstance(rejected, str) or len(rejected.strip()) < 20:
        errors.append("rejected-too-short")
    if isinstance(chosen, str) and isinstance(rejected, str) and chosen.strip() == rejected.strip():
        errors.append("preference-responses-identical")
    if errors:
        raise DatasetError(", ".join(sorted(set(errors))))
    prompt = row.get("prompt")
    prompt_row = {"input": {"messages": prompt} if isinstance(prompt, list) else {"prompt": prompt}}
    return {
        "id": str(row.get("pair_key") or row.get("id") or ""),
        "domain": DOMAIN,
        "prompt": build_messages(prompt_row),
        "chosen": [{"role": "assistant", "content": chosen.strip()}],
        "rejected": [{"role": "assistant", "content": rejected.strip()}],
        "dataset_split": field(row, "dataset_split", "datasetSplit", "train"),
        "references": get_references(row),
    }
