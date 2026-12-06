package br.com.editalradar.app.study

import org.json.JSONArray
import org.json.JSONObject
import kotlin.coroutines.resume
import kotlin.coroutines.resumeWithException
import kotlin.coroutines.suspendCoroutine

/**
 * Authenticated repository adapter that delegates all Supabase work to the existing
 * WebView client. No access/refresh token or service-role credential enters Kotlin.
 */
class WebViewStudyQuestionRepository(
    private val requestBridge: (
        action: String,
        payload: JSONObject,
        onResult: (JSONObject) -> Unit,
    ) -> Unit,
) : StudyQuestionRepository {
    override suspend fun getQuestion(questionId: Long): StudyQuestion? {
        require(questionId > 0) { "Identificador de questão inválido." }
        val response =
            request(
                "get_question",
                JSONObject().put("questionId", questionId),
            ) ?: return null
        return response.toStudyQuestion()
    }

    override suspend fun beginAnswerAttempts(questionIds: List<Long>): List<StudyAnswerAttempt> {
        require(questionIds.isNotEmpty() && questionIds.size <= 80) {
            "A solicitação deve conter entre 1 e 80 questões."
        }
        require(questionIds.all { it > 0 }) { "Identificador de questão inválido." }
        val payload = JSONObject().put("questionIds", JSONArray(questionIds.distinct()))
        val response =
            request("begin_answer_attempts", payload)
                ?: throw IllegalStateException("O servidor não retornou as tentativas.")
        val attempts = response.optJSONArray("attempts") ?: JSONArray()
        return buildList {
            for (index in 0 until attempts.length()) {
                val item = attempts.optJSONObject(index) ?: continue
                val questionId = item.optLong("questionId", -1L)
                val attemptId = item.optString("attemptId")
                if (questionId > 0 && attemptId.isNotBlank()) {
                    add(StudyAnswerAttempt(questionId = questionId, attemptId = attemptId))
                }
            }
        }
    }

    override suspend fun checkAnswer(
        questionId: Long,
        selectedOptionId: String,
        attemptId: String,
    ): StudyAnswerCheckResult {
        require(questionId > 0) { "Identificador de questão inválido." }
        require(selectedOptionId.isNotBlank() && selectedOptionId.length <= 64) {
            "Alternativa selecionada inválida."
        }
        require(attemptId.isNotBlank() && attemptId.length <= 64) {
            "Tentativa emitida pelo servidor inválida."
        }
        val response =
            request(
                "check_answer",
                JSONObject()
                    .put("questionId", questionId)
                    .put("selectedOptionId", selectedOptionId)
                    .put("attemptId", attemptId),
            ) ?: throw IllegalStateException("O servidor não retornou a correção.")
        if (!response.has("correct")) {
            throw IllegalStateException("Resposta de correção inválida.")
        }
        return StudyAnswerCheckResult(
            correct = response.getBoolean("correct"),
            explanation = response.optString("explanation"),
            replayed = response.optBoolean("replayed", false),
        )
    }

    private suspend fun request(
        action: String,
        payload: JSONObject,
    ): JSONObject? =
        suspendCoroutine { continuation ->
            requestBridge(action, payload) { envelope ->
                if (!envelope.optBoolean("ok", false)) {
                    continuation.resumeWithException(
                        IllegalStateException(
                            envelope.optString("error").ifBlank {
                                "Operação de estudo indisponível."
                            },
                        ),
                    )
                } else {
                    val value = envelope.opt("data")
                    if (value == null || value == JSONObject.NULL) {
                        continuation.resume(null)
                    } else if (value is JSONObject) {
                        continuation.resume(value)
                    } else {
                        continuation.resumeWithException(
                            IllegalStateException("Formato de resposta de estudo inválido."),
                        )
                    }
                }
            }
        }

    private fun JSONObject.toStudyQuestion(): StudyQuestion {
        val optionRows =
            optJSONArray("options")
                ?: throw IllegalStateException("Alternativas da questão indisponíveis.")
        val options =
            buildList {
                for (index in 0 until optionRows.length()) {
                    val option =
                        optionRows.optJSONObject(index)
                            ?: throw IllegalStateException("Alternativa oficial inválida.")
                    add(
                        StudyQuestionOption(
                            id = option.getString("id"),
                            text = option.getString("text"),
                        ),
                    )
                }
            }
        if (options.size < 2) {
            throw IllegalStateException("A questão não possui alternativas suficientes.")
        }

        return StudyQuestion(
            id = getLong("id"),
            statement = getString("prompt"),
            options = options,
            subject = getString("discipline"),
            examName = getString("exam_name"),
            institution = getString("board"),
            year = getInt("exam_year"),
            origin = getString("origin"),
            reviewStatus = getString("review_status"),
            source =
                OfficialQuestionSource(
                    sourceUrl = getString("source_url"),
                    rightsHolder = getString("rights_holder"),
                    licenseStatus = getString("license_status"),
                    licenseProofUrl = nullableString("license_proof_url"),
                    rightsBasis = nullableString("rights_basis"),
                    documentSha256 = nullableString("source_document_sha256"),
                    pageNumber = nullableInt("source_page"),
                    questionNumber = nullableInt("source_question_number"),
                    fingerprint = nullableString("source_fingerprint"),
                    originalPageImagePath = nullableString("source_page_image_path"),
                ),
        )
    }

    private fun JSONObject.nullableString(name: String): String? = if (isNull(name)) null else optString(name)

    private fun JSONObject.nullableInt(name: String): Int? = if (isNull(name) || !has(name)) null else optInt(name)
}
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t files < <(grep -Ei '\.sql$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#files[@]}" == 0)); then[0m
[36;1m  echo "No changed SQL files."[0m
[36;1m  exit 0[0m
[36;1mfi[0m
[36;1mpython -m pip install --disable-pip-version-check sqlfluff==3.4.2[0m
[36;1msqlfluff lint --dialect postgres "${files[@]}"[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
No changed SQL files.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mmapfile -t files < <(grep -Ei '\.sh$' "$RUNNER_TEMP/changed-files.txt" || true)[0m
[36;1mif (("${#files[@]}" == 0)); then[0m
[36;1m  echo "No changed shell scripts."[0m
[36;1m  exit 0[0m
[36;1mfi[0m
[36;1msudo apt-get update[0m
[36;1msudo apt-get install --yes shellcheck[0m
[36;1mgo install mvdan.cc/sh/v3/cmd/shfmt@v3.11.0[0m
[36;1mgo_bin="$(go env GOPATH)/bin"[0m
[36;1mexport PATH="$go_bin:$PATH"[0m
[36;1mshellcheck "${files[@]}"[0m
[36;1mshfmt -d "${files[@]}"[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
No changed shell scripts.
##[group]Run set -euo pipefail
[36;1mset -euo pipefail[0m
[36;1mgo install github.com/rhysd/actionlint/cmd/actionlint@v1.7.7[0m
[36;1mgo_bin="$(go env GOPATH)/bin"[0m
[36;1mexport PATH="$go_bin:$PATH"[0m
[36;1mactionlint -color[0m
shell: /usr/bin/bash --noprofile --norc -e -o pipefail {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
go: downloading github.com/rhysd/actionlint v1.7.7
go: downloading github.com/bmatcuk/doublestar/v4 v4.8.0
go: downloading github.com/fatih/color v1.18.0
go: downloading github.com/mattn/go-colorable v0.1.14
go: downloading github.com/mattn/go-runewidth v0.0.16
go: downloading github.com/mattn/go-shellwords v1.0.12
go: downloading github.com/robfig/cron/v3 v3.0.1
go: downloading golang.org/x/sync v0.10.0
go: downloading golang.org/x/sys v0.29.0
go: downloading gopkg.in/yaml.v3 v3.0.1
go: downloading github.com/mattn/go-isatty v0.0.20
go: downloading github.com/rivo/uniseg v0.4.7
##[group]Run gradle/actions/setup-gradle@8da46b539cd8fe6ab27ca75128919a18d757604c
with:
  gradle-version: 8.11.1
  cache-provider: enhanced
  cache-disabled: false
  cache-read-only: true
  cache-write-only: false
  cache-overwrite-existing: false
  cache-cleanup: on-success
  gradle-home-cache-includes: caches
notifications

  add-job-summary: always
  add-job-summary-as-pr-comment: never
  dependency-graph: disabled
  dependency-graph-report-dir: dependency-graph-reports
  dependency-graph-continue-on-failure: true
  build-scan-publish: false
  validate-wrappers: true
  allow-snapshot-wrappers: false
  gradle-home-cache-strict-match: false
  workflow-job-context: null
  github-token: ***
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
##[endgroup]
Merged default JDK locations into /home/runner/.m2/toolchains.xml
Enhanced Caching: This build is using the proprietary 'gradle-actions-caching' provider for optimized caching support. See https://github.com/gradle/actions/blob/main/DISTRIBUTION.md for terms of use and opt-out instructions.
##[group]Restore Gradle state from cache
Cache hit for restore-key: gradle-home-v2|Linux-X64|analyze[cf9391a79452e92f75c809cda09fe8f4]-5305f9f2a56b96b94e06fdaf594bc4544450e450
Received 0 of 1038534 (0.0%), 0.0 MBs/sec
Received 1038534 of 1038534 (100.0%), 1.0 MBs/sec
Cache Size: ~1 MB (1038534 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/391074e3-8b3a-4a0f-9f2c-fed35a822466/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Cache restored successfully
Restored cache entry with key gradle-home-v2|Linux-X64|quality[39812a63cd10781329e759d3ec503916]-32679617bf500b60a2bbf1f5933338342fd63903 in 1632ms
Cache hit for: gradle-instrumented-jars-v2-dc783c1dee702ee45776f66fd35d8824
Cache hit for: gradle-transforms-v2-f26d77acae872af929d3f799eeb4adbe
Cache hit for: gradle-groovy-dsl-v2-0e476552c373e87a7286fff0867a7f38
Cache hit for: gradle-dependencies-v2-5ef24dbaf83d48f60b7d271592fdc614
Received 86510 of 86510 (100.0%), 0.2 MBs/sec
Cache Size: ~0 MB (86510 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/bccaf171-a43b-4824-8032-a879109ed222/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Cache restored successfully
Restored cache entry with key gradle-instrumented-jars-v2-dc783c1dee702ee45776f66fd35d8824 in 1091ms
Received 134686 of 134686 (100.0%), 0.2 MBs/sec
Cache Size: ~0 MB (134686 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/15450a70-9194-442b-b3ec-46ec01c17507/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Cache restored successfully
Restored cache entry with key gradle-groovy-dsl-v2-0e476552c373e87a7286fff0867a7f38 in 1210ms
Received 0 of 167325392 (0.0%), 0.0 MBs/sec
Received 0 of 208766020 (0.0%), 0.0 MBs/sec
Received 75497472 of 167325392 (45.1%), 35.9 MBs/sec
Received 58720256 of 208766020 (28.1%), 28.0 MBs/sec
Received 163577856 of 167325392 (97.8%), 51.9 MBs/sec
Received 163577856 of 208766020 (78.4%), 52.0 MBs/sec
Received 167325392 of 167325392 (100.0%), 52.0 MBs/sec
Cache Size: ~160 MB (167325392 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/bb95cf53-97db-4c78-8afe-ab98b70e23d0/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Received 208766020 of 208766020 (100.0%), 57.8 MBs/sec
Cache Size: ~199 MB (208766020 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/518760a5-42c3-4201-b284-873f0e58dd71/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Cache restored successfully
Restored cache entry with key gradle-dependencies-v2-5ef24dbaf83d48f60b7d271592fdc614 in 4301ms
Cache restored successfully
Restored cache entry with key gradle-transforms-v2-f26d77acae872af929d3f799eeb4adbe in 4469ms
##[endgroup]
##[group]All Gradle Wrapper jars are valid

##[endgroup]
##[group]Provision Gradle 8.11.1
Cache hit for: gradle-8.11.1
Received 0 of 136562194 (0.0%), 0.0 MBs/sec
Received 79691776 of 136562194 (58.4%), 38.0 MBs/sec
Received 136562194 of 136562194 (100.0%), 47.8 MBs/sec
Cache Size: ~130 MB (136562194 B)
[command]/usr/bin/tar -xf /home/runner/work/_temp/4dc915fe-5ab5-49ec-a52c-aeb994085966/cache.tzst -P -C /home/runner/work/editalradar/editalradar --use-compress-program unzstd
Cache restored successfully
Restored Gradle distribution gradle-8.11.1 from cache to /home/runner/work/_temp/.gradle-actions/gradle-installations/downloads/gradle-8.11.1-bin.zip
[command]/usr/bin/unzip -o -q /home/runner/work/_temp/.gradle-actions/gradle-installations/downloads/gradle-8.11.1-bin.zip
Extracted Gradle 8.11.1 to /home/runner/work/_temp/.gradle-actions/gradle-installations/installs/gradle-8.11.1
Provisioned Gradle executable /home/runner/work/_temp/.gradle-actions/gradle-installations/installs/gradle-8.11.1/bin/gradle
##[endgroup]
##[group]Run gradle lintDebug --no-daemon --max-workers=2
[36;1mgradle lintDebug --no-daemon --max-workers=2[0m
shell: /usr/bin/bash -e {0}
env:
  JAVA_HOME: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  JAVA_HOME_17_X64: /opt/hostedtoolcache/Java_Temurin-Hotspot_jdk/17.0.21-2/x64
  MAVEN_ARGS: -ntp
  GOTOOLCHAIN: local
  GRADLE_ACTION_ID: gradle/actions/setup-gradle
  GRADLE_USER_HOME: /home/runner/.gradle
  GRADLE_BUILD_ACTION_SETUP_COMPLETED: true
  DEVELOCITY_INJECTION_INIT_SCRIPT_NAME: gradle-actions.inject-develocity.init.gradle
  DEVELOCITY_INJECTION_CUSTOM_VALUE: gradle-actions
  GITHUB_DEPENDENCY_GRAPH_ENABLED: false
##[endgroup]
To honour the JVM settings for this build a single-use Daemon process will be forked. For more on this, please refer to https://docs.gradle.org/8.11.1/userguide/gradle_daemon.html#sec:disabling_the_daemon in the Gradle documentation.
Daemon will be stopped at the end of the build 
> Task :app:checkKotlinGradlePluginConfigurationErrors SKIPPED
> Task :app:preBuild UP-TO-DATE
> Task :app:preDebugBuild UP-TO-DATE
> Task :app:generateDebugResValues
> Task :app:checkDebugAarMetadata
> Task :app:processDebugGoogleServices
> Task :app:mapDebugSourceSetPaths
> Task :app:generateDebugResources
> Task :app:packageDebugResources
> Task :app:mergeDebugResources
> Task :app:createDebugCompatibleScreenManifests
> Task :app:extractDeepLinksDebug
> Task :app:parseDebugLocalResources
> Task :app:processDebugMainManifest
> Task :app:processDebugManifest
> Task :app:processDebugManifestForPackage
> Task :app:javaPreCompileDebug
> Task :app:preDebugAndroidTestBuild SKIPPED
> Task :app:generateDebugAndroidTestResValues
> Task :app:extractProguardFiles
> Task :app:preDebugUnitTestBuild UP-TO-DATE
> Task :app:processDebugResources

> Task :app:compileDebugKotlin
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/EditalRadarMessagingService.kt:21:18 This declaration overrides a deprecated member but is not marked as deprecated itself. Please add the '@Deprecated' annotation or suppress the diagnostic.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/EditalRadarMessagingService.kt:22:15 'fun onNewToken(p0: String): Unit' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/EditalRadarMessagingService.kt:72:26 'constructor(p0: Context!): Notification.Builder' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/EditalRadarMessagingService.kt:81:14 'fun setPriority(p0: Int): Notification.Builder!' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/EditalRadarMessagingService.kt:81:39 'static field PRIORITY_DEFAULT: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:142:60 'static field SOFT_INPUT_ADJUST_RESIZE: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:510:13 'var databaseEnabled: Boolean' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:521:13 'var allowFileAccessFromFileURLs: Boolean' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:522:13 'var allowUniversalAccessFromFileURLs: Boolean' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1115:20 'var statusBarColor: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1116:47 'var systemUiVisibility: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1119:41 'static field SYSTEM_UI_FLAG_LIGHT_STATUS_BAR: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1121:40 'static field SYSTEM_UI_FLAG_LIGHT_STATUS_BAR: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1126:45 'static field SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1128:44 'static field SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1130:24 'var navigationBarColor: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1135:30 'var systemUiVisibility: Int' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1205:18 'val token: Task<String!>' is deprecated. Deprecated in Java.
w: file:///home/runner/work/editalradar/editalradar/android/app/src/main/java/br/com/editalradar/app/MainActivity.kt:1308:30 'constructor(p0: Context!): Notification.Builder' is deprecated. Deprecated in Java.

> Task :app:compileDebugJavaWithJavac NO-SOURCE
> Task :app:bundleDebugClassesToCompileJar
> Task :app:generateDebugLintReportModel
> Task :app:generateDebugAndroidTestLintModel
> Task :app:generateDebugUnitTestLintModel
> Task :app:lintAnalyzeDebugAndroidTest
> Task :app:lintAnalyzeDebugUnitTest
> Task :app:lintAnalyzeDebug

> Task :app:lintReportDebug
Wrote HTML report to file:///home/runner/work/editalradar/editalradar/android/app/build/reports/lint-results-debug.html

> Task :app:lintDebug
gradle/actions: Writing build results to /home/runner/work/_temp/.gradle-actions/build-results/__run_11-1796581010605.json

BUILD SUCCESSFUL in 48s
27 actionable tasks: 27 executed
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
  GRADLE_ACTION_ID: gradle/actions/setup-gradle
  GRADLE_USER_HOME: /home/runner/.gradle
  GRADLE_BUILD_ACTION_SETUP_COMPLETED: true
  DEVELOCITY_INJECTION_INIT_SCRIPT_NAME: gradle-actions.inject-develocity.init.gradle
  DEVELOCITY_INJECTION_CUSTOM_VALUE: gradle-actions
  GITHUB_DEPENDENCY_GRAPH_ENABLED: false
##[endgroup]
Post job cleanup.
In post-action step
Enhanced Caching: This build is using the proprietary 'gradle-actions-caching' provider for optimized caching support. See https://github.com/gradle/actions/blob/main/DISTRIBUTION.md for terms of use and opt-out instructions.
Cache is read-only: will not save state for use in subsequent builds.
##[group]Generating Job Summary


<table>
    <tr>
        <th>Gradle Root Project</th>
        <th>Requested Tasks</th>
        <th>Gradle Version</th>
        <th>Build Outcome</th>
        <th>Build&nbsp;Scan®</th>
    </tr>
    <tr>
        <td>EditalRadarAndroid</td>
        <td>lintDebug</td>
        <td align='center'>8.11.1 :information_source:</td>
        <td align='center'>:white_check_mark:</td>
        <td><a href="https://scans.gradle.com" rel="nofollow" target="_blank"><img src="https://img.shields.io/badge/Not%20published-lightgrey" alt="Build Scan not published" /></a></td>
    </tr>
</table>

<p>:information_source: Gradle version is out of date — consider upgrading. See <a href="https://docs.gradle.org/current/userguide/feature_lifecycle.html#eol_support">Gradle release lifecycle</a></p>

============================
<h4>Gradle State Caching - ⚡ Enhanced (read-only)</h4>

**[Enhanced Caching](https://github.com/gradle/actions/blob/main/docs/setup-gradle.md#enhanced-caching)** uses the proprietary `gradle-actions-caching` provider. See [DISTRIBUTION.md](https://github.com/gradle/actions/blob/main/DISTRIBUTION.md) for terms of use and opt-out instructions.

<details>
<summary>Entries: 5 restored (360Mb), 0 saved (0Mb) - Expand for more details</summary>

[Cache was read-only](https://github.com/gradle/actions/blob/main/docs/setup-gradle.md#using-the-cache-read-only) — by default, the action only writes to the cache for jobs running on the default branch.

<table>
    <tr><td></td><th>Count</th><th>Total Size (Mb)</th><th>Total Time (ms)</th></tr>
    <tr><td>Entries Restored</td>
        <td>5</td>
        <td>360</td>
        <td>12703</td>
    </tr>
    <tr><td>Entries Saved</td>
        <td>0</td>
        <td>0</td>
        <td>0</td>
    </tr>
</table>

<pre>
Entry: Gradle User Home
    Requested Key : gradle-home-v2|Linux-X64|quality[39812a63cd10781329e759d3ec503916]-32679617bf500b60a2bbf1f5933338342fd63903
    Restored  Key : gradle-home-v2|Linux-X64|analyze[cf9391a79452e92f75c809cda09fe8f4]-5305f9f2a56b96b94e06fdaf594bc4544450e450
              Size: 1 MB (1038534 B)
              Time: 1632 ms
              (Entry restored: partial match found)
    Saved     Key : 
              Size: 
              Time: 
              (Entry not saved: cache is read-only)
---
Entry: dependencies
    Requested Key : gradle-dependencies-v2-5ef24dbaf83d48f60b7d271592fdc614
    Restored  Key : gradle-dependencies-v2-5ef24dbaf83d48f60b7d271592fdc614
              Size: 199 MB (208766020 B)
              Time: 4301 ms
              (Entry restored: exact match found)
    Saved     Key : 
              Size: 
              Time: 
              (Entry not saved: cache is read-only)
---
Entry: instrumented-jars
    Requested Key : gradle-instrumented-jars-v2-dc783c1dee702ee45776f66fd35d8824
    Restored  Key : gradle-instrumented-jars-v2-dc783c1dee702ee45776f66fd35d8824
              Size: 0 MB (86510 B)
              Time: 1091 ms
              (Entry restored: exact match found)
    Saved     Key : 
              Size: 
              Time: 
              (Entry not saved: cache is read-only)
---
Entry: groovy-dsl
    Requested Key : gradle-groovy-dsl-v2-0e476552c373e87a7286fff0867a7f38
    Restored  Key : gradle-groovy-dsl-v2-0e476552c373e87a7286fff0867a7f38
              Size: 0 MB (134686 B)
              Time: 1210 ms
              (Entry restored: exact match found)
    Saved     Key : 
              Size: 
              Time: 
              (Entry not saved: cache is read-only)
---
Entry: transforms
    Requested Key : gradle-transforms-v2-f26d77acae872af929d3f799eeb4adbe
    Restored  Key : gradle-transforms-v2-f26d77acae872af929d3f799eeb4adbe
              Size: 160 MB (167325392 B)
              Time: 4469 ms
              (Entry restored: exact match found)
    Saved     Key : 
              Size: 
              Time: 
              (Entry not saved: cache is read-only)
</pre>
</details>

##[endgroup]
##[notice]Gradle 8.11.1 is out of date: consider updating to the latest Gradle version. See https://docs.gradle.org/current/userguide/feature_lifecycle.html#eol_support
Completed post-action step
Post job cleanup.
Caching is not enabled. Caching is skipped.
Post job cleanup.
[command]/opt/hostedtoolcache/go/1.24.2/x64/bin/go env GOMODCACHE
[command]/opt/hostedtoolcache/go/1.24.2/x64/bin/go env GOCACHE
/home/runner/go/pkg/mod
/home/runner/.cache/go-build
Primary key was not generated. Please check the log messages above for more errors or information
Post job cleanup.
Post job cleanup.
[command]/usr/bin/git version
git version 2.56.1
Temporarily overriding HOME='/home/runner/work/_temp/7e60e89d-08e9-44f9-a0d5-228f06fd9397' before making global git config changes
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
Terminate orphan process: pid (4109) (java)
