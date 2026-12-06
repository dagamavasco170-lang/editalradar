const REQUEST_EVENT = "editalradar:native-study-request";
const MAX_QUESTION_IDS = 80;
const MAX_RESPONSE_CHARS = 32_000;
const QUESTION_COLUMNS = [
  "id",
  "discipline",
  "topic",
  "difficulty",
  "board",
  "exam_name",
  "exam_year",
  "prompt",
  "options",
  "source_url",
  "rights_holder",
  "license_status",
  "license_proof_url",
  "rights_basis",
  "source_document_sha256",
  "source_page",
  "source_question_number",
  "source_fingerprint",
  "source_page_image_path",
  "origin",
  "review_status",
].join(", ");

function isPositiveSafeInteger(value) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

function isUuid(value) {
  if (typeof value !== "string" || !/^[0-9a-f-]{36}$/i.test(value)) {
    return false;
  }
  const segments = value.split("-");
  return (
    segments.map((segment) => segment.length).join("-") === "8-4-4-4-12" &&
    /^[1-8]/i.test(segments[2]) &&
    /^[89ab]/i.test(segments[3])
  );
}

function sendResponse(windowObject, requestId, ok, data, error) {
  const response = {
    action: "study_response",
    requestId,
    ok,
    ...(ok
      ? { data }
      : {
          error: String(error || "Operação de estudo indisponível.").slice(
            0,
            240,
          ),
        }),
  };
  const serialized = JSON.stringify(response);
  if (serialized.length > MAX_RESPONSE_CHARS) {
    windowObject.EditalRadarNative.postMessage(
      JSON.stringify({
        requestId,
        ok: false,
        error: "Resposta excede o limite permitido.",
      }),
    );
    return;
  }
  windowObject.EditalRadarNative.postMessage(serialized);
}

async function getQuestion(authClient, payload) {
  const questionId = payload?.questionId;
  if (!isPositiveSafeInteger(questionId)) {
    throw new Error("Identificador de questão inválido.");
  }
  const { data, error } = await authClient
    .from("study_questions")
    .select(QUESTION_COLUMNS)
    .eq("id", questionId)
    .eq("published", true)
    .maybeSingle();
  if (error) throw error;
  return data || null;
}

async function beginAnswerAttempts(authClient, payload) {
  const ids = payload?.questionIds;
  if (
    !Array.isArray(ids) ||
    ids.length < 1 ||
    ids.length > MAX_QUESTION_IDS ||
    ids.some((id) => !isPositiveSafeInteger(id))
  ) {
    throw new Error("Lista de questões inválida.");
  }
  const questionIds = [...new Set(ids)];
  const { data, error } = await authClient.rpc(
    "begin_study_question_answer_attempts",
    { p_question_ids: questionIds },
  );
  if (error) throw error;
  const attempts = Array.isArray(data?.attempts) ? data.attempts : [];
  return {
    attempts: attempts
      .filter(
        (item) =>
          questionIds.includes(item?.question_id) && isUuid(item?.attempt_id),
      )
      .map((item) => ({
        questionId: item.question_id,
        attemptId: item.attempt_id,
      })),
  };
}

async function checkAnswer(authClient, payload) {
  const questionId = payload?.questionId;
  const selectedAnswer = payload?.selectedOptionId;
  const attemptId = payload?.attemptId;
  if (!isPositiveSafeInteger(questionId)) {
    throw new Error("Identificador de questão inválido.");
  }
  if (
    typeof selectedAnswer !== "string" ||
    !selectedAnswer.trim() ||
    selectedAnswer.length > 64
  ) {
    throw new Error("Alternativa selecionada inválida.");
  }
  if (!isUuid(attemptId)) {
    throw new Error("Tentativa emitida pelo servidor inválida.");
  }
  const { data, error } = await authClient.rpc("check_study_question_answer", {
    p_question_id: questionId,
    p_selected_answer: selectedAnswer,
    p_attempt_id: attemptId,
  });
  if (error) throw error;
  if (!data || typeof data.correct !== "boolean") {
    throw new Error("Resposta de correção inválida.");
  }
  return {
    correct: data.correct,
    explanation: typeof data.explanation === "string" ? data.explanation : "",
    replayed: data.replayed === true,
  };
}

export function installAndroidStudyBridge({
  authClient,
  windowObject = typeof window === "undefined" ? null : window,
} = {}) {
  if (
    !windowObject?.addEventListener ||
    !authClient?.from ||
    !authClient?.rpc
  ) {
    return () => {};
  }

  const handleRequest = async (event) => {
    const detail = event?.detail;
    const requestId = detail?.requestId;
    const action = detail?.action;
    const payload =
      detail?.payload && typeof detail.payload === "object"
        ? detail.payload
        : {};
    if (
      typeof requestId !== "string" ||
      !/^[a-zA-Z0-9-]{1,64}$/.test(requestId)
    ) {
      return;
    }

    try {
      let data;
      if (action === "get_question") {
        data = await getQuestion(authClient, payload);
      } else if (action === "begin_answer_attempts") {
        data = await beginAnswerAttempts(authClient, payload);
      } else if (action === "check_answer") {
        data = await checkAnswer(authClient, payload);
      } else {
        throw new Error("Operação de estudo não permitida.");
      }
      sendResponse(windowObject, requestId, true, data);
    } catch (error) {
      sendResponse(
        windowObject,
        requestId,
        false,
        null,
        error?.message || error,
      );
    }
  };

  windowObject.addEventListener(REQUEST_EVENT, handleRequest);
  return () => windowObject.removeEventListener(REQUEST_EVENT, handleRequest);
}

export const androidStudyBridgeProtocol = Object.freeze({
  requestEvent: REQUEST_EVENT,
  questionColumns: QUESTION_COLUMNS,
  maxQuestionIds: MAX_QUESTION_IDS,
});
Checking formatting...
All matched files use Prettier code style!
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t manifests < <(grep -Ei '\.webmanifest$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mmapfile -t xml_files < <(grep -Ei '\.(xml|svg)$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mfor file in "${manifests[@]}"; do[0m
[36;1m  python3 -m json.tool "$file" >/dev/null[0m
[36;1mdone[0m
[36;1mif (("${#xml_files[@]}" > 0)); then[0m
[36;1m  sudo apt-get update[0m
[36;1m  sudo apt-get install --yes libxml2-utils[0m
[36;1m  for file in "${xml_files[@]}"; do[0m
[36;1m    xmllint --noout "$file"[0m
[36;1m    formatted="$(mktemp)"[0m
[36;1m    xmllint --format "$file" > "$formatted"[0m
[36;1m    diff -u "$file" "$formatted"[0m
[36;1m    rm -f "$formatted"[0m
[36;1m  done[0m
[36;1mfi[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t env_files < <(grep -Ei '(^|/)\.env\.example$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mmapfile -t requirement_files < <(grep -Ei '(^|/)requirements[^/]*\.txt$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#env_files[@]}" == 0 && "${#requirement_files[@]}" == 0)); then[0m
[36;1m  echo "No changed environment examples or Python requirements files."[0m
[36;1m  exit 0[0m
[36;1mfi[0m
[36;1mpython -m pip install --disable-pip-version-check packaging==25.0[0m
[36;1mpython - "${env_files[@]}" -- "${requirement_files[@]}" <<'PY'[0m
[36;1mimport re[0m
[36;1mimport sys[0m
[36;1mfrom pathlib import Path[0m
[36;1mfrom packaging.requirements import Requirement[0m
[36;1m[0m
[36;1mseparator = sys.argv.index("--")[0m
[36;1menv_files = [Path(value) for value in sys.argv[1:separator]][0m
[36;1mrequirement_files = [Path(value) for value in sys.argv[separator + 1:]][0m
[36;1massignment = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*=.*$")[0m
[36;1m[0m
[36;1mfor path in env_files:[0m
[36;1m    seen = set()[0m
[36;1m    for number, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):[0m
[36;1m        line = raw_line.strip()[0m
[36;1m        if not line or line.startswith("#"):[0m
[36;1m            continue[0m
[36;1m        if not assignment.fullmatch(line):[0m
[36;1m            raise SystemExit(f"{path}:{number}: invalid environment assignment")[0m
[36;1m        key = line.split("=", 1)[0][0m
[36;1m        if key in seen:[0m
[36;1m            raise SystemExit(f"{path}:{number}: duplicate environment key {key}")[0m
[36;1m        seen.add(key)[0m
[36;1m[0m
[36;1mfor path in requirement_files:[0m
[36;1m    for number, raw_line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1):[0m
[36;1m        line = raw_line.strip()[0m
[36;1m        if not line or line.startswith("#") or line.startswith(("-r ", "--requirement ")):[0m
[36;1m            continue[0m
[36;1m        try:[0m
[36;1m            Requirement(line)[0m
[36;1m        except Exception as error:[0m
[36;1m            raise SystemExit(f"{path}:{number}: invalid requirement: {error}") from error[0m
[36;1mPY[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
No changed environment examples or Python requirements files.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t files < <(grep -Ei '\.(js|mjs|cjs)$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mfor file in "${files[@]}"; do[0m
[36;1m  node --check "$file"[0m
[36;1mdone[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
##[group]Run denoland/setup-deno@22d081ff2d3a40755e97629de92e3bcbfa7cf2ed
with:
  deno-version: 2.x
  deno-binary-name: deno
  cache: false
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
Going to install stable version 2.9.8.
Downloading Deno from https://github.com/denoland/deno/releases/download/v2.9.8/deno-x86_64-unknown-linux-gnu.zip.
[command]/usr/bin/unzip -o -q /home/runner/work/_temp/58f89c89-3f63-4fab-8036-97140d44d1f6
Cached Deno to /opt/hostedtoolcache/deno/2.9.8/x64.
Installation complete.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t deno_files < <(grep -Ei '^supabase/functions/.*\.(js|ts)$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mmapfile -t typed_files < <(grep -Ei '\.(ts|tsx)$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#deno_files[@]}" > 0)); then[0m
[36;1m  deno lint --rules-exclude=no-import-prefix,no-unversioned-import,no-explicit-any "${deno_files[@]}"[0m
[36;1melse[0m
[36;1m  echo "No changed Deno Edge Function files."[0m
[36;1mfi[0m
[36;1mif (("${#typed_files[@]}" > 0)); then[0m
[36;1m  deno check --no-lock --node-modules-dir=auto "${typed_files[@]}"[0m
[36;1melse[0m
[36;1m  echo "No changed TypeScript files for type checking."[0m
[36;1mfi[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
No changed Deno Edge Function files.
No changed TypeScript files for type checking.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t files < <(grep -Ei '\.py$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mmapfile -t notebooks < <(grep -Ei '\.ipynb$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#files[@]}" == 0 && "${#notebooks[@]}" == 0)); then[0m
[36;1m  echo "No changed Python files or notebooks."[0m
[36;1m  exit 0[0m
[36;1mfi[0m
[36;1mpython -m pip install --disable-pip-version-check ruff==0.11.8 nbqa==1.9.1 nbformat==5.10.4[0m
[36;1mif (("${#files[@]}" > 0)); then[0m
[36;1m  ruff check --output-format=github "${files[@]}"[0m
[36;1m  ruff format --check "${files[@]}"[0m
[36;1mfi[0m
[36;1mfor notebook in "${notebooks[@]}"; do[0m
[36;1m  python -m nbformat validate "$notebook"[0m
[36;1m  nbqa ruff check "$notebook"[0m
[36;1m  nbqa ruff format --check "$notebook"[0m
[36;1mdone[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
No changed Python files or notebooks.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t files < <(grep -Ei '\.(kt|kts)$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#files[@]}" == 0)); then[0m
[36;1m  echo "No changed Kotlin files."[0m
[36;1m  exit 0[0m
[36;1mfi[0m
[36;1mcurl --fail --silent --show-error --location \[0m
[36;1m  https://github.com/pinterest/ktlint/releases/download/1.5.0/ktlint \[0m
[36;1m  --output "$RUNNER_TEMP/ktlint"[0m
[36;1mchmod +x "$RUNNER_TEMP/ktlint"[0m
[36;1m"$RUNNER_TEMP/ktlint" --relative "${files[@]}"[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:2:1: Imports must be ordered in lexicographic order without any empty lines in-between with "java", "javax", "kotlin" and aliases in the end (standard:import-ordering)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:51:1: Unused import (standard:no-unused-imports)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:120:30: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:123:37: Expected a newline (standard:if-else-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:123:37: Missing { ... } (standard:multiline-if-else)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:124:18: Expected a newline (standard:if-else-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:124:18: Missing { ... } (standard:multiline-if-else)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:124:66: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:127:42: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:128:56: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:133:43: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:134:61: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:149:32: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:167:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:171:19: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:179:52: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:180:14: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:185:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:192:70: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:196:70: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:204:34: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:205:88: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:211:51: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:212:52: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:212:82: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:219:5: Expected a blank line for this declaration (standard:blank-line-before-declaration)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:245:19: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:254:55: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:285:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:289:32: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:293:31: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:296:54: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:304:79: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:307:26: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:346:23: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:351:41: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:351:141: Exceeded max line length (140) (standard:max-line-length)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:351:147: Missing newline before ")" (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:360:14: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:380:29: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:380:141: Exceeded max line length (140) (standard:max-line-length)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:380:169: Missing newline before ")" (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:383:46: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:385:62: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:393:17: Unexpected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:409:30: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:427:38: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:434:43: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:438:72: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:477:75: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:506:35: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:507:44: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:507:60: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:507:76: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:515:43: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:515:52: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:515:85: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:515:141: Exceeded max line length (140) (standard:max-line-length)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:515:145: Missing newline before ")" (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:517:39: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:518:39: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:522:48: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:524:29: Unexpected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:526:51: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:528:29: Unexpected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:534:81: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:541:33: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:542:49: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:542:64: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:542:91: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:542:115: Function body should be replaced with body expression (standard:function-expression-body)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:547:40: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:547:55: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:547:69: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:547:102: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:556:41: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:556:56: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:556:68: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:561:41: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:569:1: Unexpected indentation (8) (should be 12) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:570:1: Unexpected indentation (9) (should be 13) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:571:1: Unexpected indentation (9) (should be 13) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:572:1: Unexpected indentation (9) (should be 13) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:573:1: Unexpected indentation (9) (should be 13) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:574:1: Unexpected indentation (8) (should be 12) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:574:38: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:574:59: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:574:75: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:575:1: Unexpected indentation (12) (should be 16) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:577:1: Unexpected indentation (12) (should be 16) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:578:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:578:64: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:579:1: Unexpected indentation (12) (should be 16) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:580:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:582:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:583:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:584:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:585:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:586:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:587:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:588:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:589:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:590:1: Unexpected indentation (28) (should be 32) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:591:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:592:1: Unexpected indentation (28) (should be 32) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:593:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:594:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:595:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:596:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:597:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:598:1: Unexpected indentation (24) (should be 28) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:598:31: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:599:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:600:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:601:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:602:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:603:1: Unexpected indentation (20) (should be 24) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:604:1: Unexpected indentation (16) (should be 20) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:605:1: Unexpected indentation (12) (should be 16) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:606:1: Unexpected indentation (8) (should be 12) (standard:indent)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:608:49: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:608:64: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:608:78: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:608:95: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:613:51: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:613:66: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:613:93: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:629:40: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:650:56: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:654:54: Expected newline before '?.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:654:65: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:657:118: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:659:43: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:659:51: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:659:81: Argument should be on a separate line (unless all arguments can fit a single line) (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:659:141: Exceeded max line length (140) (standard:max-line-length)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:659:158: Missing newline before ")" (standard:argument-list-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:665:55: Line is exceeding max line length. Break line after '=' in binary expression (standard:binary-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:665:141: Exceeded max line length (140) (standard:max-line-length)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:677:67: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:684:54: Expected newline before '?.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:684:65: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:703:33: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:719:48: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:732:48: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:732:67: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:732:84: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:749:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:768:30: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:793:39: First line of body expression fits on same line as function signature (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:802:31: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:804:33: Missing newline after "(" (standard:wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:804:37: Missing newline after "," (standard:wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:804:38: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:811:40: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:835:17: Missing newline before ")" (standard:wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:846:11: Expected a newline (standard:if-else-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:846:11: Missing { ... } (standard:multiline-if-else)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:885:57: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:892:18: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:899:64: Function body should be replaced with body expression (standard:function-expression-body)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:903:39: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:903:54: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:903:69: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:903:84: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:905:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:913:108: Redundant "toString()" call in string template (standard:string-template)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:914:25: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:919:5: Expected a blank line for this declaration (standard:blank-line-before-declaration)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:920:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:930:29: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:930:36: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:931:30: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:932:28: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:932:35: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:933:31: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:934:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:934:34: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:934:51: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:950:39: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:959:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:963:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:965:107: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:973:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1017:26: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1023:30: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1038:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1046:34: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1046:51: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1046:74: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1090:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1096:30: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1096:44: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1110:32: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1110:62: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1131:47: Missing trailing comma before ")" (standard:trailing-comma-on-declaration-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1150:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1157:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1160:55: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1168:40: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1168:55: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1168:72: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1168:83: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1171:11: Expected a newline (standard:if-else-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1171:11: Missing { ... } (standard:multiline-if-else)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1173:29: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1176:29: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1180:78: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1183:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1189:28: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1209:31: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1209:34: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1215:32: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1221:21: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1242:24: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1277:25: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1293:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1295:44: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1297:29: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1297:40: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1299:15: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1301:28: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1301:39: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1303:15: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1306:20: Expected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1312:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1316:27: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1326:26: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1339:90: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1341:13: Unexpected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1346:13: Unexpected newline before '.' (standard:chain-method-continuation)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1368:24: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1370:13: Expected a blank line for this declaration (standard:blank-line-before-declaration)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1371:13: Expected a blank line for this declaration (standard:blank-line-before-declaration)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1371:48: Newline expected after opening parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1371:66: Parameter should start on a newline (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1371:99: Newline expected before closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1371:102: First line of body expression fits on same line as function signature (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1394:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1408:40: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1431:33: Missing trailing comma before ")" (standard:trailing-comma-on-call-site)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1436:42: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1460:38: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1473:38: First line of body expression fits on same line as function signature (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1482:31: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:22:24: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:30:9: No whitespace expected between opening parenthesis and first parameter name (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:30:33: No whitespace expected between last parameter and closing parenthesis (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:37:24: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:64:24: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:84:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:84:22: Newline expected before expression body (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:110:26: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:112:23: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:114:30: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:138:22: A multiline expression should start on a new line (standard:multiline-expression-wrapping)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:153:67: First line of body expression fits on same line as function signature (standard:function-signature)
android/app/src/main/java/br/com/editalradar/app/study/WebViewStudyQuestionRepository.kt:156:61: First line of body expression fits on same line as function signature (standard:function-signature)
18:13:14.092 [main] WARN com.pinterest.ktlint.cli.internal.KtlintCommandLine -- Lint has found errors than can be autocorrected using 'ktlint --format'

Summary error count (descending) by rule:
  standard:multiline-expression-wrapping: 67
  standard:function-signature: 48
  standard:indent: 36
  standard:trailing-comma-on-call-site: 33
  standard:chain-method-continuation: 27
  standard:argument-list-wrapping: 14
  standard:trailing-comma-on-declaration-site: 7
  standard:max-line-length: 5
  standard:blank-line-before-declaration: 4
  standard:if-else-wrapping: 4
  standard:multiline-if-else: 4
  standard:wrapping: 3
  standard:function-expression-body: 2
  standard:binary-expression-wrapping: 1
  standard:import-ordering: 1
  standard:no-unused-imports: 1
  standard:string-template: 1
##[error]Process completed with exit code 1.
##[group]Run {
[36;1m{[0m
[36;1m  echo "## Code quality checks"[0m
[36;1m  echo[0m
[36;1m  echo "Changed files were checked with language-specific formatters, linters and syntax validators."[0m
[36;1m  echo "Existing files outside the change set are not mass-reformatted by CI."[0m
[36;1m} >> "$GITHUB_STEP_SUMMARY"[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
Post job cleanup.
Caching is not enabled. Caching is skipped.
Post job cleanup.
Post job cleanup.
[command]/usr/bin/git version
git version 2.56.1
Temporarily overriding HOME='/home/runner/work/_temp/25bf3551-98d6-4993-b24d-f358c9edb899' before making global git config changes
Adding repository directory to the temporary git global config as a safe directory
[command]/usr/bin/git config --global --add safe.directory /home/runner/work/editalradar/editalradar
Removing SSH command configuration
[command]/usr/bin/git config --local --name-only --get-regexp core\.sshCommand
[command]/usr/bin/git submodule foreach --recursive sh -c "git config --local --name-only --get-regexp 'core\.sshCommand' && git config --local --unset-all 'core.sshCommand' || :"
Removing HTTP extra header
[command]/usr/bin/git config --local --name-only --get-regexp http\.https\:\/\/github\.com\/\.extraheader
[command]/usr/bin/git submodule foreach --recursive sh -c "git config --local --name-only --get-regexp 'http\.https\:\/\/github\.com\/\.extraheader' && git config --local --unset-all 'http.https://github.com/.extraheader' || :"
Removing includeIf entries pointing to credentials config files
[command]/usr/bin/git config --local --name-only --get-regexp ^includeIf\.gitdir:
[command]/usr/bin/git submodule foreach --recursive git config --local --show-origin --name-only --get-regexp remote.origin.url
Cleaning up orphan processes
