import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const readProjectFile = (path) =>
  readFile(new URL(path, import.meta.url), "utf8");
const markdownContainsExactLink = (markdown, expectedUrl) =>
  [...markdown.matchAll(/\[[^\]]+\]\(([^)\s]+)\)/g)].some(
    ([, linkedUrl]) => linkedUrl === expectedUrl,
  );
const nativeHeader = await readProjectFile(
  "../android/app/src/main/java/br/com/editalradar/app/NativeHeader.kt",
);

const [
  android,
  serviceWorker,
  styles,
  androidGradle,
  androidWorkflow,
  appUpdate,
  updateReceiver,
  nativeYouTubePlayerActivity,
  androidManifest,
  nativeBridge,
  app,
] = await Promise.all([
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/MainActivity.kt",
  ),
  readProjectFile("../public/sw.js"),
  readProjectFile("../src/styles.css"),
  readProjectFile("../android/app/build.gradle.kts"),
  readProjectFile("../.github/workflows/android-release.yml"),
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/AppUpdateManager.kt",
  ),
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/UpdateInstallReceiver.kt",
  ),
  readProjectFile(
    "../android/app/src/main/java/br/com/editalradar/app/study/NativeYouTubePlayerActivity.kt",
  ),
  readProjectFile("../android/app/src/main/AndroidManifest.xml"),
  readProjectFile("../src/lib/android-bridge.js"),
  readProjectFile("../src/App.jsx"),
]);
const [
  androidProjectGradle,
  versionCatalog,
  androidSettings,
  androidApkWorkflow,
  androidReadme,
  androidSmokeScript,
  viteConfig,
  androidSmokeWorkflow,
  automationRecovery,
  automationHealth,
  clientTelemetry,
  diagnosticsFunction,
  diagnosticsMigration,
  failureReporter,
  clientDiagnosticsSummary,
  questionAutomationScript,
  questionFactory,
  readme,
] = await Promise.all([
  readProjectFile("../android/build.gradle.kts"),
  readProjectFile("../android/gradle/libs.versions.toml"),
  readProjectFile("../android/settings.gradle.kts"),
  readProjectFile("../.github/workflows/android-apk.yml"),
  readProjectFile("../android/README.md"),
  readProjectFile("../scripts/android-emulator-smoke.sh"),
  readProjectFile("../vite.config.js"),
  readProjectFile("../.github/workflows/android-emulator-smoke.yml"),
  readProjectFile("../.github/workflows/automation-recovery.yml"),
  readProjectFile("../.github/workflows/automation-health.yml"),
  readProjectFile("../src/lib/telemetry.js"),
  readProjectFile("../supabase/functions/diagnostics-ingest/index.ts"),
  readProjectFile(
    "../supabase/migrations/20261123221350_app_diagnostics_log_sink.sql",
  ),
  readProjectFile("../.github/workflows/ci-failure-report.yml"),
  readProjectFile("../.github/workflows/client-diagnostics-summary.yml"),
  readProjectFile("../.github/scripts/question-automation.mjs"),
  readProjectFile("../supabase/functions/question-factory/index.ts"),
  readProjectFile("../README.md"),
]);

test("monitor de saúde considera somente execuções schedule/manual e fecha alertas recuperados", () => {
  assert.match(automationHealth, /event: "schedule"/);
  assert.match(automationHealth, /event: "workflow_dispatch"/);
  assert.match(automationHealth, /scheduledResponse\.data\.workflow_runs/);
  assert.match(automationHealth, /manualResponse\.data\.workflow_runs/);
  assert.match(
    automationHealth,
    /\.sort\(\(a, b\) => new Date\(b\.created_at\) - new Date\(a\.created_at\)\)/,
  );
  const scheduledWorkflows =
    automationHealth.match(/const workflows = \[([\s\S]*?)\n\s*\];/)?.[1] || "";
  assert.match(scheduledWorkflows, /source-monitor\.yml/);
  assert.match(scheduledWorkflows, /dependency-autofix\.yml/);
  assert.doesNotMatch(scheduledWorkflows, /question-automation\.yml/);
  assert.match(automationHealth, /maxAgeHours: 12/);
  assert.doesNotMatch(scheduledWorkflows, /maxAgeHours: 36/);
  assert.match(automationHealth, /maxAgeHours: 192/);
  assert.match(
    automationHealth,
    /\["failure", "timed_out", "startup_failure", "action_required"\]\.includes\(run\.conclusion\)/,
  );
  assert.doesNotMatch(automationHealth, /run\.conclusion !== "success"/);
  assert.ok(
    automationHealth.includes(
      'issues.update({ owner: context.repo.owner, repo: context.repo.repo, issue_number: existing.number, state: "closed", state_reason: "completed" })',
    ),
  );
});

test("recuperação automática seleciona somente falhas recentes elegíveis do SHA atual da main", () => {
  assert.match(automationRecovery, /item\.head_branch === "main"/);
  assert.match(
    automationRecovery,
    /mainBranchResponse = await github\.rest\.repos\.getBranch/,
  );
  assert.match(
    automationRecovery,
    /const currentMainSha = mainBranchResponse\.data\.commit\.sha/,
  );
  assert.match(automationRecovery, /item\.head_sha === currentMainSha/);
  assert.match(
    automationRecovery,
    /response\.data\.workflow_runs\s+\.filter\(item =>/,
  );
  assert.match(
    automationRecovery,
    /\["schedule", "workflow_dispatch", "push"\]\.includes\(item\.event\)/,
  );
  assert.match(automationRecovery, /item\.status === "completed"/);
  assert.match(
    automationRecovery,
    /\["timed_out", "cancelled"\]\.includes\(item\.conclusion\)/,
  );
  assert.match(automationRecovery, /item\.run_attempt < 2/);
  assert.match(automationRecovery, /listJobsForWorkflowRun/);
  assert.match(automationRecovery, /job\.status === "completed"/);
  assert.match(
    automationRecovery,
    /\["timed_out", "cancelled"\]\.includes\(job\.conclusion\)/,
  );
  assert.match(
    automationRecovery,
    /falhas determinísticas não são reexecutadas automaticamente/,
  );
  assert.match(automationRecovery, /item\.run_attempt < 2/);
  assert.match(
    automationRecovery,
    /sort\(\(a, b\) => new Date\(b\.created_at\) - new Date\(a\.created_at\)\)/,
  );
  assert.match(automationRecovery, /catch \(error\)/);
});

test("recuperação automática usa endpoint REST válido para reexecutar falhas", () => {
  assert.match(
    automationRecovery,
    /POST \/repos\/\{owner\}\/\{repo\}\/actions\/jobs\/\{job_id\}\/rerun/,
  );
  assert.doesNotMatch(
    automationRecovery,
    /github\.rest\.actions\.reRunFailedJobs/,
  );
});

test("fila administrativa limita renderização inicial e permite carregar mais registros", () => {
  assert.match(
    app,
    /discoveryVisibleLimit, setDiscoveryVisibleLimit\] = useState\(15\)/,
  );
  assert.match(
    app,
    /filteredDiscoveryItems\.slice\(0, discoveryVisibleLimit\)/,
  );
  assert.match(
    app,
    /visibleDiscoveryItems\.length < filteredDiscoveryItems\.length/,
  );
  assert.match(app, /Carregar mais 15/);
});

test("automação de questões agendada exige credencial service_role", () => {
  assert.match(
    questionAutomationScript,
    /credentialRole !== "service_role" && !isModernSecretKey/,
  );
  assert.match(questionAutomationScript, /sb_secret_/);
  assert.match(
    questionAutomationScript,
    /if \(!SERVICE_KEY\.startsWith\("sb_secret_"\)\) \{/,
  );
  assert.match(questionFactory, /async function verifyLegacyServiceRoleToken/);
  assert.match(questionFactory, /payload\?\.role !== "service_role"/);
  assert.match(
    questionFactory,
    /study_question_automation_topics\?select=id&limit=0/,
  );
  assert.match(questionFactory, /const maxAttempts = 2/);
  assert.match(
    questionFactory,
    /transientStatuses = new Set\(\[500, 502, 503, 504\]\)/,
  );
  assert.match(
    questionFactory,
    /Gemini HTTP [\s\S]*?repetindo uma única vez após espera curta/,
  );
  assert.match(questionFactory, /retry-after/);
  assert.match(
    questionFactory,
    /function isTransientGeminiAvailabilityFailure/,
  );
  assert.match(
    questionFactory,
    /isTransientGeminiAvailabilityFailure\(error\)/,
  );
  assert.match(
    questionFactory,
    /selectScheduledTopics\(fairDue, remainingDailyRuns\)/,
  );
  assert.match(questionFactory, /createGeminiRequestRateLimiter\(\)/);
  assert.match(questionFactory, /await waitForRequestSlot\(\)/);
  assert.match(questionAutomationScript, /MAX_SCHEDULED_TOPICS_PER_BATCH/);
  assert.match(
    questionAutomationScript,
    /processableIds\.length >= runTopicLimit/,
  );
  assert.match(questionFactory, /status: "deferred"/);
  assert.match(questionFactory, /deferred,/);
  assert.match(questionFactory, /Disjuntor do Gemini ativado/);
  assert.match(
    questionAutomationScript,
    /Assuntos adiados por indisponibilidade temporária/,
  );
  assert.match(questionFactory, /Nenhum provedor alternativo será acionado/);
});

test("resumo de diagnósticos identifica chave anon sem abrir permissões públicas", () => {
  assert.match(clientDiagnosticsSummary, /credentialRole === "anon"/);
  assert.match(
    clientDiagnosticsSummary,
    /não libere acesso público à tabela de diagnósticos/,
  );
});

test("Android calcula versão patch e versionCode monotônicos automaticamente", () => {
  assert.ok(
    androidWorkflow.includes("Calculate Android release version automatically"),
  );
  assert.ok(
    androidWorkflow.includes(
      "version[0] * 1_000_000 + version[1] * 1_000 + version[2]",
    ),
  );
  assert.ok(androidWorkflow.includes("versionCode"));
  assert.ok(androidWorkflow.includes("patch = 1000 + run_number"));
  assert.ok(androidWorkflow.includes("github.event_name == 'push'"));
  assert.ok(androidWorkflow.includes("cancel-in-progress: false"));
  assert.ok(androidWorkflow.includes("release_required"));
  assert.match(
    androidWorkflow,
    /needs\.android-build\.outputs\.release_required == 'true'/,
  );
  const releasePathFilters = [
    ...androidWorkflow.matchAll(/^ {4}paths:\s*\n((?:^ {6}- .*\n)+)/gm),
  ]
    .map((match) => match[1])
    .join("\n");
  assert.ok(releasePathFilters.includes("android/app/src"));
  assert.ok(releasePathFilters.includes("android/app/build.gradle.kts"));
  assert.ok(releasePathFilters.includes("android/gradle.properties"));
  assert.ok(
    releasePathFilters.includes("scripts/platform-resilience.node-test.mjs"),
  );
  assert.ok(
    releasePathFilters.includes(
      "scripts/android-release-automation.node-test.mjs",
    ),
  );
  assert.ok(!releasePathFilters.includes("android-emulator-smoke"));
  assert.ok(!releasePathFilters.includes("android/README"));
});

test("mudanças compartilhadas do site e testes web não disparam publicação Android assinada", () => {
  const releasePathFilters = [
    ...androidWorkflow.matchAll(/^ {4}paths:\s*\n((?:^ {6}- .*\n)+)/gm),
  ]
    .map((match) => match[1])
    .join("\n");
  assert.doesNotMatch(releasePathFilters, /^\s+- "src\/\*\*"/m);
  assert.match(androidSmokeWorkflow, /src\/\*\*/);
});

test("workflow Android calcula a versão no CI e docs apontam para a release mais recente", () => {
  assert.ok(androidWorkflow.includes(String.raw`versionName\s*=\s*`));
  assert.ok(androidWorkflow.includes(String.raw`versionCode\s*=\s*`));
  assert.match(androidWorkflow, /code = version\[0\] \* 1_000_000/);
  assert.doesNotMatch(
    androidWorkflow,
    /Validate Android version against latest published release/,
  );
  const baseVersion = androidGradle.match(/versionName = ["']([^"']+)["']/);
  const baseCode = androidGradle.match(/versionCode = ([0-9]+)/);
  const latestReleaseUrl =
    "https://github.com/dagamavasco170-lang/editalradar/releases/latest";
  assert.ok(baseVersion && baseCode);
  assert.ok(
    markdownContainsExactLink(androidReadme, latestReleaseUrl),
    "README Android deve apontar para a release mais recente, sem fixar uma versão antiga",
  );
  assert.ok(
    markdownContainsExactLink(readme, latestReleaseUrl),
    "README principal deve apontar para a release mais recente",
  );
  assert.doesNotMatch(androidReadme, /Versão estável publicada: [0-9]/);
  assert.doesNotMatch(readme, /android-v[0-9]+\.[0-9]+\.[0-9]+/);
  assert.doesNotMatch(androidReadme, /Para cada versão Android, incremente/);
  assert.match(
    androidReadme,
    /O workflow publica automaticamente uma nova GitHub Release/,
  );
  assert.match(
    androidReadme,
    /O CI calcula `versionName` e `versionCode` para cada compilação/,
  );
  assert.doesNotMatch(androidReadme, /versionCode\s+[0-9]+/);
  assert.ok(androidReadme.includes("O APK é o pacote para instalação direta."));
});

test("WebView mantém navegação interna restrita à origem e ao caminho do app", () => {
  assert.match(android, /private fun isInternalAppUrl\(uri: Uri\)/);
  assert.match(android, /HOME_PATH = "\/editalradar\/"/);
  assert.match(android, /uri\.encodedUserInfo != null/);
  assert.match(android, /uri\.port != -1 && uri\.port != 443/);
  assert.ok(android.includes("path.split('/').none { segment ->"));
  assert.ok(android.includes("val decoded = Uri.decode(segment)"));
  assert.match(
    android,
    /decoded == "\." \|\| decoded == "\.\." \|\| decoded\.contains/,
  );
  assert.match(
    android,
    /webViewAssetLoader != null && uri\.host\.equals\(DEBUG_ASSET_HOST/,
  );
});

test("WebView bloqueia frames externos, conteúdo misto e certificados inválidos", () => {
  assert.match(android, /if \(!request\.isForMainFrame\) \{/);
  assert.ok(android.includes("if (isInternalAppUrl(uri)) return false"));
  assert.ok(
    android.includes(
      "return YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(",
    ),
  );
  assert.match(android, /WebSettings\.MIXED_CONTENT_NEVER_ALLOW/);
  assert.match(android, /WebViewFeature\.WEB_MESSAGE_LISTENER/);
  assert.match(android, /WebViewCompat\.addWebMessageListener/);
  assert.ok(android.includes("val payload = message.data ?: return"));
  assert.ok(
    android.includes('val allowedOrigins = linkedSetOf("https://$HOME_HOST")'),
  );
  assert.ok(
    android.includes('allowedOrigins.add("https://$DEBUG_ASSET_HOST")'),
  );
  assert.match(android, /WebViewAssetLoader\.Builder\(\)/);
  assert.match(android, /WebViewAssetLoader\.PathHandler/);
  assert.match(
    android,
    /webViewAssetLoader\?\.shouldInterceptRequest\(request\.url\)/,
  );
  assert.match(
    android,
    /!isMainFrame \|\| !isTrustedNativeBridgeOrigin\(sourceOrigin\)/,
  );
  assert.doesNotMatch(android, /addJavascriptInterface|JavascriptInterface/);
  assert.match(android, /setAcceptThirdPartyCookies\(webView, false\)/);
  assert.match(android, /handler\?\.cancel\(\)/);
  assert.match(android, /safeBrowsingEnabled = true/);
});

test("destinos vindos de notificações são validados antes de abrir no aplicativo", () => {
  assert.match(android, /private fun resolvePushUrl\(value: String\): String/);
  assert.match(
    android,
    /if \(isInternalAppUrl\(uri\)\) uri\.toString\(\) else appHomeUrl\(\)/,
  );
  assert.match(
    android,
    /target\.startsWith\("\/\/"\) -> return appHomeUrl\(\)/,
  );
  assert.match(android, /private fun appHomeUrl\(\): String/);
  assert.match(android, /DEBUG_ASSET_HOME_URL else HOME_URL/);
});

test("ponte Android limita ações ao WebMessageListener de origem confiável", () => {
  assert.match(
    nativeBridge,
    /typeof window\[BRIDGE_NAME\]\?\.postMessage === "function"/,
  );
  assert.match(nativeBridge, /JSON\.stringify\(\{ \.\.\.payload, action \}\)/);
  assert.match(android, /MAX_NATIVE_MESSAGE_CHARS = 2_048/);
  assert.match(android, /"request_notification_permission"/);
  assert.match(android, /"request_fcm_token"/);
  assert.match(android, /"show_notification"/);
  assert.match(android, /abandonSession\(sessionId\)/);
  assert.ok(app.includes('sendNativeMessage("request_fcm_token")'));
  assert.ok(
    app.includes('sendNativeMessage("request_notification_permission")'),
  );
  assert.doesNotMatch(app, /window\.EditalRadarNative/);
});

test("WebView recria uma instância nova quando o renderizador Android é encerrado", () => {
  assert.match(android, /private lateinit var contentRoot: FrameLayout/);
  assert.ok(android.includes("override fun onRenderProcessGone("));
  const rendererCallbackStart = android.indexOf(
    "override fun onRenderProcessGone(",
  );
  assert.ok(
    android
      .slice(rendererCallbackStart - 100, rendererCallbackStart)
      .includes("@android.annotation.TargetApi(Build.VERSION_CODES.O)"),
  );
  assert.ok(android.includes("private fun recoverFromRendererTermination("));
  assert.ok(android.includes("container?.removeView(goneView)"));
  assert.ok(android.includes("goneView.destroy()"));
  assert.ok(android.includes("webView = replacement"));
  assert.ok(android.includes("configureWebView()"));
  assert.ok(android.includes("replacement.loadUrl(appHomeUrl())"));
  assert.ok(android.includes("EditalRadarWebView"));
  assert.ok(android.includes("Feche e abra o aplicativo novamente."));
});

test("Android registra falhas da WebView com detalhes sanitizados apenas em builds de teste", () => {
  assert.ok(
    android.includes("onConsoleMessage(consoleMessage: ConsoleMessage)"),
  );
  assert.ok(
    android.includes(
      "val debugBuild = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0",
    ),
  );
  assert.ok(android.includes("val safeDetails = if (debugBuild)"));
  assert.ok(android.includes("consoleMessage.message()"));
  assert.ok(
    android.includes("access_token|refresh_token|api[_-]?key|authorization"),
  );
  assert.ok(android.includes("[redacted-token]"));
  assert.ok(android.includes('"JavaScript error"'));
  assert.ok(android.includes("Resource load error"));
  assert.ok(android.includes('SafeLogger.w("EditalRadarWebView", "HTTP'));
  assert.ok(!android.includes('Log.w("EditalRadarWebView", "HTTP'));
  assert.ok(androidSmokeScript.includes("EditalRadarWebView:W"));
});

test("Android desanexa a WebView e encerra callbacks antes de destruir a Activity", () => {
  const destroyStart = android.indexOf("override fun onDestroy()");
  const destroyEnd = android.indexOf("\n    }", destroyStart);
  const destroyBlock = android.slice(destroyStart, destroyEnd);
  const detachIndex = destroyBlock.indexOf(
    "(retiringWebView.parent as? ViewGroup)?.removeView(retiringWebView)",
  );
  const stopIndex = destroyBlock.indexOf("retiringWebView.stopLoading()");
  const historyIndex = destroyBlock.indexOf("retiringWebView.clearHistory()");
  const destroyIndex = destroyBlock.indexOf("retiringWebView.destroy()");
  assert.ok(detachIndex >= 0 && stopIndex > detachIndex);
  assert.ok(historyIndex > stopIndex && destroyIndex > historyIndex);
  assert.ok(destroyBlock.includes("webPageReady = false"));
  assert.ok(destroyBlock.includes("pendingFcmTokenDelivery = false"));
  assert.ok(destroyBlock.includes("appUpdateManager.close()"));
});

test("gerenciador de atualizações cancela callbacks ao ser encerrado", () => {
  assert.ok(appUpdate.includes("private val closed = AtomicBoolean(false)"));
  assert.ok(appUpdate.includes("if (closed.get()) return"));
  assert.ok(appUpdate.includes("if (!closed.get()) onComplete(result)"));
  assert.ok(appUpdate.includes("if (!closed.get()) onProgress(percentage)"));
  assert.ok(
    appUpdate.includes("if (!closed.compareAndSet(false, true)) return"),
  );
  assert.ok(appUpdate.includes("worker.shutdownNow()"));
  assert.ok(appUpdate.includes("mainHandler.removeCallbacksAndMessages(null)"));

  const downloadStart = appUpdate.indexOf("fun downloadAndVerify(");
  const downloadEnd = appUpdate.indexOf(
    "private fun findAvailableRelease()",
    downloadStart,
  );
  const downloadBlock = appUpdate.slice(downloadStart, downloadEnd);
  assert.match(downloadBlock, /if \(!closed\.get\(\)\)\s*\{\s*mainHandler\.post\s*\{/);
  assert.ok(downloadBlock.includes("if (!closed.get()) onComplete(result)"));
  assert.ok(
    downloadBlock.includes(
      "if (!closed.get()) onComplete(Result.failure(error))",
    ),
  );

  const archiveStart = appUpdate.indexOf("private fun downloadReleaseApk(");
  const archiveEnd = appUpdate.indexOf(
    "private fun openReleaseAssetConnection(",
    archiveStart,
  );
  const archiveBlock = appUpdate.slice(archiveStart, archiveEnd);
  assert.ok(archiveBlock.includes("if (!closed.get()) onProgress(percentage)"));
  assert.ok(archiveBlock.includes("if (!closed.get()) onProgress(100)"));
});

test("download de atualização ignora callback tardio após Activity ser encerrada", () => {
  const callbackStart = android.indexOf("onComplete = { result ->");
  const callbackEnd = android.indexOf(
    "\n            }\n        )",
    callbackStart,
  );
  const callback = android.slice(callbackStart, callbackEnd);
  const guardIndex = callback.indexOf(
    "if (isFinishing || isDestroyed) return@downloadAndVerify",
  );
  const dialogIndex = callback.indexOf("downloadDialog?.dismiss()");
  const buttonIndex = callback.indexOf(
    "nativeHeaderState.updateEnabled = true",
  );
  assert.ok(
    guardIndex >= 0 && dialogIndex > guardIndex && buttonIndex > guardIndex,
  );
});

test("WebView só fica pronta após a interface React montar", () => {
  assert.ok(
    android.includes(
      "private fun verifyAppMounted(targetView: WebView, attempt: Int = 0)",
    ),
  );
  assert.ok(
    android.includes(
      "Boolean(document.querySelector('.app-shell') && window.__EDITALRADAR_APP_READY__ === true)",
    ),
  );
  assert.ok(app.includes("window.__EDITALRADAR_APP_READY__ = true;"));
  assert.ok(app.includes("window.__EDITALRADAR_APP_READY__ = false;"));
  assert.ok(app.includes('setAuthMode("login");'));
  assert.ok(app.includes("setShowAuth(true);"));
  assert.ok(android.includes('if (result == "true")'));
  assert.ok(
    android.includes("React app shell was not mounted after 10 checks"),
  );
  assert.ok(
    android.includes(
      "O aplicativo não conseguiu iniciar. Toque aqui para tentar novamente.",
    ),
  );
  assert.ok(android.includes("if (pendingFcmTokenDelivery) requestFcmToken()"));
  assert.ok(
    android.includes(
      'nativeHeaderState.statusText = if (online) "Cerne Concursos • pronto" else "Cerne Concursos • disponível offline"',
    ),
  );
});

test("Android atualiza o token FCM ao retomar a página confiável", () => {
  assert.ok(android.includes("private var webPageReady = false"));
  assert.ok(android.includes("private var fcmTokenRequestInFlight = false"));
  assert.ok(android.includes("override fun onPageStarted("));
  assert.ok(android.includes("override fun onPageFinished("));
  assert.ok(android.includes("webPageReady = false"));
  assert.ok(
    android.includes(
      "runCatching { isInternalAppUrl(Uri.parse(url)) }.getOrDefault(false)",
    ),
  );
  assert.ok(android.includes("if (isTrustedPage) verifyAppMounted(view)"));
  const resumeStart = android.indexOf("override fun onResume()");
  const resumeEnd = android.indexOf(
    "private fun showPendingInstallFailureIfAny()",
    resumeStart,
  );
  const resumeBlock = android.slice(resumeStart, resumeEnd);
  assert.ok(resumeBlock.includes("if (webPageReady) {"));
  assert.ok(
    resumeBlock.includes(
      "window.dispatchEvent(new Event('editalradar:refresh-questions'))",
    ),
  );
  assert.ok(resumeBlock.includes("requestFcmToken()"));
  assert.ok(android.includes("if (isFinishing || isDestroyed) return"));
  assert.ok(android.includes("if (fcmTokenRequestInFlight) return"));
  assert.ok(android.includes("fcmTokenRequestInFlight = true"));
  assert.ok(android.includes("fcmTokenRequestInFlight = false"));
  assert.ok(
    android.includes(
      "if (isFinishing || isDestroyed) return@addOnCompleteListener",
    ),
  );
  assert.ok(
    android.includes(
      'getSharedPreferences("editalradar_push", Context.MODE_PRIVATE)',
    ),
  );
});

test("callbacks nativos assíncronos só chegam à WebView oficial e pronta", () => {
  assert.ok(android.includes("private fun isTrustedWebPageReady(): Boolean"));
  assert.ok(
    android.includes(
      "!::webView.isInitialized || !webPageReady || isFinishing || isDestroyed",
    ),
  );
  assert.ok(android.includes("return isInternalAppUrl(currentUri)"));
  assert.ok(android.includes("private fun postToTrustedWebPage("));
  assert.ok(
    android.includes("targetWebView !== webView || !isTrustedWebPageReady()"),
  );
  assert.ok(android.includes("retryFcmTokenDelivery: Boolean = false"));
  assert.ok(android.includes("pendingFcmTokenDelivery = true"));
  assert.ok(android.includes("if (pendingFcmTokenDelivery) requestFcmToken()"));
  const permissionStart = android.indexOf(
    "private fun dispatchNativeNotificationPermission(",
  );
  const permissionEnd = android.indexOf(
    "private fun configureNotifications()",
    permissionStart,
  );
  assert.ok(permissionStart >= 0 && permissionEnd > permissionStart);
  assert.ok(
    android
      .slice(permissionStart, permissionEnd)
      .includes("postToTrustedWebPage(script)"),
  );

  const tokenDispatchStart = android.indexOf("private fun dispatchFcmToken(");
  const tokenDispatchEnd = android.indexOf(
    "private fun dispatchFcmStatus(",
    tokenDispatchStart,
  );
  assert.ok(tokenDispatchStart >= 0 && tokenDispatchEnd > tokenDispatchStart);
  assert.ok(
    android
      .slice(tokenDispatchStart, tokenDispatchEnd)
      .includes("postToTrustedWebPage(script, retryFcmTokenDelivery = true)"),
  );

  const statusDispatchStart = android.indexOf("private fun dispatchFcmStatus(");
  const statusDispatchEnd = android.indexOf(
    "override fun onResume()",
    statusDispatchStart,
  );
  assert.ok(
    statusDispatchStart >= 0 && statusDispatchEnd > statusDispatchStart,
  );
  assert.ok(
    android
      .slice(statusDispatchStart, statusDispatchEnd)
      .includes("postToTrustedWebPage(script)"),
  );
});

test("telas principais removem fundos e gradientes claros no modo escuro", () => {
  for (const selector of [
    'html[data-theme="dark"] .candidate-dashboard',
    'html[data-theme="dark"] .source-notice',
    'html[data-theme="dark"] .alerts-panel',
    'html[data-theme="dark"] .pci-catalog-notice',
    'html[data-theme="dark"] .contest-card',
    'html[data-theme="dark"] .org-icon',
    'html[data-theme="dark"] .help-card',
    'html[data-theme="dark"] .mini-avatar',
    'html[data-theme="dark"] .dashboard-focus',
    'html[data-theme="dark"] .study-target-card',
    'html[data-theme="dark"] .focus-timer-panel',
    'html[data-theme="dark"] .focus-timer-dial',
  ]) {
    assert.ok(styles.includes(selector), `regra escura ausente: ${selector}`);
  }
});

test("modo escuro é persistido no navegador e sincronizado com o tema nativo Android", () => {
  assert.ok(app.includes('safeSetItem("er-theme", JSON.stringify(nextTheme))'));
  assert.ok(app.includes('aria-pressed={theme === "dark"}'));
  assert.ok(styles.includes('html[data-theme="dark"]'));
  assert.ok(styles.includes("color-scheme: dark"));
  assert.ok(
    android.includes(
      'private const val NATIVE_UI_PREFERENCES = "editalradar_ui"',
    ),
  );
  assert.ok(android.includes('private const val DARK_THEME_KEY = "dark_mode"'));
  assert.ok(android.includes(".getBoolean(DARK_THEME_KEY, false)"));
  assert.ok(android.includes(".putBoolean(DARK_THEME_KEY, dark)"));
  assert.ok(
    android.includes(
      '"set_theme" -> applyNativeTheme(message.optString("theme") == "dark")',
    ),
  );
  assert.ok(android.includes("themedAlertDialogBuilder()"));
  assert.ok(android.includes("Theme_Material_Dialog_Alert"));
  assert.ok(android.includes("window.navigationBarColor = background"));
  assert.ok(android.includes("if (online) Color.rgb(27, 60, 55)"));
  assert.ok(
    (
      android.match(
        /setBackgroundColor\(if \(isDarkThemeEnabled\) Color\.rgb\(13, 22, 36\) else Color\.WHITE\)/g,
      ) || []
    ).length >= 2,
    "a WebView inicial e a recriada após falha precisam respeitar o tema escuro",
  );
  assert.doesNotMatch(android, /AlertDialog\.Builder\(this\)/);
});

test("mudanças no frontend também executam o teste de WebView Android", () => {
  for (const path of [
    '      - "vite.config.js"',
    '      - "index.html"',
    '      - "src/**"',
    '      - "public/**"',
    '      - "package.json"',
    '      - "package-lock.json"',
  ]) {
    assert.ok(
      androidSmokeWorkflow.includes(path),
      `gatilho Android ausente: ${path}`,
    );
  }
});

test("build web transpila sintaxe para WebView antiga do Android 10", () => {
  assert.ok(viteConfig.includes('target: "chrome70"'));
  assert.ok(viteConfig.includes("optional chaining/nullish coalescing"));
  assert.ok(androidReadme.includes("Chrome 70"));
});

test("Android usa R8 compatível com metadados Kotlin 2.4, Gradle 8.14 e target API 36", () => {
  assert.match(androidGradle, /compileSdk = 36/);
  assert.match(androidGradle, /targetSdk = 36/);
  assert.match(versionCatalog, /agp = "8\.13\.2"/);
  assert.match(versionCatalog, /kotlin = "2\.4\.21"/);
  assert.match(androidSettings, /classpath\("com\.android\.tools:r8:9\.1\.29"\)/);
  assert.match(
    androidProjectGradle,
    /alias\(libs\.plugins\.android\.application\) apply false/,
  );
  assert.match(
    androidProjectGradle,
    /alias\(libs\.plugins\.kotlin\.android\) apply false/,
  );
  assert.match(
    androidProjectGradle,
    /alias\(libs\.plugins\.kotlin\.compose\) apply false/,
  );
  assert.ok(androidWorkflow.includes("gradle-version: 8.14"));
  assert.ok(androidApkWorkflow.includes("gradle-version: 8.14"));
  assert.ok(androidWorkflow.includes('target_sdk.group(1) != "36"'));
  assert.ok(androidReadme.includes("targetSdk 36"));
});

test("permissão de instalação usa Activity Result API sem callback legado", () => {
  assert.ok(
    android.includes("ActivityResultContracts.StartActivityForResult()"),
  );
  assert.ok(
    android.includes(
      "updateInstallPermissionLauncher = registerForActivityResult(",
    ),
  );
  assert.ok(
    android.includes("updateInstallPermissionLauncher.launch(settingsIntent)"),
  );
  assert.ok(
    android.includes("private fun resumePendingUpdateAfterPermission()"),
  );
  assert.ok(android.includes("PENDING_UPDATE_APK_KEY"));
  assert.doesNotMatch(android, /startActivityForResult\(/);
  assert.doesNotMatch(android, /override fun onActivityResult\(/);
  assert.doesNotMatch(android, /APP_UPDATE_PERMISSION_REQUEST/);
});

test("release Android só publica depois de instalação e atualização real em Android 10", () => {
  assert.ok(androidWorkflow.includes("  android-smoke:"));
  assert.match(
    androidWorkflow,
    /needs:\s*\[freshness,\s*android-build,\s*android-smoke,\s*supabase-migrations-preflight\]/,
  );
  assert.ok(
    androidWorkflow.includes(
      "needs.supabase-migrations-preflight.outputs.pending == 'false'",
    ),
  );
  assert.ok(
    androidWorkflow.includes("needs.freshness.outputs.eligible == 'true'"),
  );
  assert.ok(androidWorkflow.includes("github.event_name != 'pull_request'"));
  assert.ok(
    androidWorkflow.includes(
      "Final freshness check immediately before publishing",
    ),
  );
  assert.ok(
    androidWorkflow.includes("group: editalradar-android-release-publish"),
  );
  assert.ok(androidWorkflow.includes("cancel-in-progress: false"));
  assert.ok(androidWorkflow.includes("needs.freshness.outputs.target_sha"));
  assert.ok(
    androidWorkflow.includes("needs.android-smoke.result == 'success'"),
  );
  assert.ok(androidWorkflow.includes("api-level: 29"));
  assert.ok(androidWorkflow.includes("ANDROID_I_WANT_MY_TCG=yes"));
  assert.ok(
    androidWorkflow.includes(
      'script: bash "$GITHUB_WORKSPACE/scripts/android-emulator-smoke.sh"',
    ),
  );
  assert.ok(
    androidSmokeScript.includes(
      'RELEASES_FILE="$RUNNER_TEMP/android-releases.json"',
    ),
  );
  assert.ok(
    androidSmokeScript.includes(
      'printf \'%s\' "$RELEASES_JSON" >"$RELEASES_FILE"',
    ),
  );
  assert.ok(androidSmokeScript.includes("json.load(releases_file)"));
  assert.ok(
    !androidSmokeScript.includes('python3 - "$APP_VERSION" "$RELEASES_JSON"'),
  );
  assert.ok(androidSmokeScript.includes("/releases?per_page=50"));
  assert.ok(androidSmokeScript.includes('release.get("draft")'));
  assert.ok(androidSmokeScript.includes('release.get("prerelease")'));
  assert.ok(
    androidSmokeScript
      .split("\n")
      .some(
        (line) =>
          line.includes("re.fullmatch") &&
          line.includes("android-v(") &&
          line.includes("\d+"),
      ),
  );
  assert.ok(androidSmokeScript.includes("max(previous_candidates"));
  assert.ok(androidSmokeScript.includes('adb install "$PREVIOUS_APK"'));
  assert.ok(androidSmokeScript.includes('adb install -r "$CURRENT_APK"'));
  assert.ok(androidSmokeScript.includes("versionName=$APP_VERSION"));
  assert.ok(androidSmokeScript.includes("versionCode=$VERSION_CODE"));
  assert.ok(
    androidSmokeScript.includes(
      'adb shell am start -W -n "$APP_ID/.MainActivity"',
    ),
  );
});

test("navegação de retorno WebView usa o dispatcher AndroidX", () => {
  assert.ok(android.includes("import androidx.activity.ComponentActivity"));
  assert.ok(android.includes("import androidx.activity.OnBackPressedCallback"));
  assert.ok(android.includes("class MainActivity : ComponentActivity()"));
  assert.ok(
    android.includes(
      "onBackPressedDispatcher.addCallback(this, webViewBackCallback)",
    ),
  );
  assert.ok(android.includes("webViewBackCallback.isEnabled = canGoBack"));
  assert.ok(android.includes("override fun doUpdateVisitedHistory("));
  assert.ok(android.includes("updateWebViewBackNavigation(view.canGoBack())"));
  assert.doesNotMatch(android, /override fun onBackPressed\(/);
  assert.ok(android.includes("ActivityResultContracts.RequestPermission()"));
  assert.ok(android.includes("registerForActivityResult("));
  assert.ok(
    android.includes(
      "notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)",
    ),
  );
  assert.ok(android.includes("notificationPermissionRequestPending = false"));
  assert.doesNotMatch(android, /override fun onRequestPermissionsResult\(/);
  assert.ok(
    androidManifest.includes('android:enableOnBackInvokedCallback="true"'),
  );
});

test("layout Android preserva áreas seguras ao usar edge-to-edge", () => {
  assert.ok(android.includes("enableEdgeToEdge("));
  assert.ok(android.includes("WindowInsets.safeDrawing"));
  assert.ok(android.includes("windowInsetsPadding(WindowInsets.safeDrawing)"));
  assert.doesNotMatch(android, /setOnApplyWindowInsetsListener/);
});

test("WebView respeita o ciclo de vida e recupera a página inicial", () => {
  assert.match(android, /val restoredWebState = savedInstanceState != null/);
  assert.match(android, /else if \(!restoredWebState\)/);
  assert.match(android, /webView\.onPause\(\)/);
  assert.match(android, /webView\.onResume\(\)/);
});

test("Android escolhe o cache offline antes da primeira navegação da WebView", () => {
  const createStart = android.indexOf("override fun onCreate(");
  const buildScreenStart = android.indexOf(
    "private fun buildScreen()",
    createStart,
  );
  const createBlock = android.slice(createStart, buildScreenStart);
  const configureIndex = createBlock.indexOf("configureWebView()");
  const connectivityIndex = createBlock.indexOf("refreshConnectivity()");
  const navigationIndices = [
    createBlock.indexOf("webView.loadUrl(HOME_URL)"),
    createBlock.indexOf("webView.loadUrl(resolvePushUrl(pushUrl))"),
  ].filter((index) => index >= 0);
  assert.ok(configureIndex >= 0 && connectivityIndex > configureIndex);
  assert.ok(navigationIndices.length > 0);
  assert.ok(navigationIndices.every((index) => index > connectivityIndex));
});

test("controles nativos Android respeitam alvos de toque de 48 dp", () => {
  assert.ok(nativeHeader.includes(".heightIn(min = 48.dp)"));
  assert.ok(nativeHeader.includes("Button("));
  assert.ok(nativeHeader.includes(".weight(1f)"));
  assert.ok(android.includes("val composeRoot = ComposeView(this)"));
  assert.ok(android.includes("setContentView(composeRoot)"));
  assert.ok(android.includes("LegacyWebViewScreen("));
  assert.ok(android.includes("AndroidView("));
  assert.ok(android.includes("factory = { content }"));
  assert.ok(android.includes("Modifier.weight(1f).fillMaxWidth()"));
});

test("smoke test Android inicializa ADB com tentativas limitadas e reinício do daemon", () => {
  assert.ok(androidSmokeScript.includes("ensure_adb_ready()"));
  assert.ok(androidSmokeScript.includes("for attempt in $(seq 1 5)"));
  assert.ok(androidSmokeScript.includes("timeout 15 adb start-server"));
  assert.ok(
    androidSmokeScript.includes(
      'state="$(timeout 15 adb get-state 2>/dev/null || true)"',
    ),
  );
  assert.ok(androidSmokeScript.includes('[[ "$state" == "device" ]]'));
  assert.ok(androidSmokeScript.includes("adb kill-server"));
  assert.ok(
    androidSmokeScript.includes("ADB não conseguiu confirmar o emulador"),
  );
});

test("smoke test Android confirma o conteúdo principal, não apenas a Activity", () => {
  assert.ok(androidSmokeScript.includes("uiautomator dump"));
  assert.ok(androidSmokeScript.includes("catalog_content_ready()"));
  assert.ok(androidSmokeScript.includes("Resultados do catálogo"));
  assert.ok(androidSmokeScript.includes("Próxima página"));
  assert.ok(androidSmokeScript.includes("CONTENT_READY"));
  assert.ok(
    androidSmokeScript.includes(
      "Conteúdo principal do catálogo Compose confirmado.",
    ),
  );
});

test("smoke test Android recupera ANR do launcher sem aceitar XML antigo", () => {
  assert.ok(androidSmokeScript.includes("capture_window_xml()"));
  assert.ok(androidSmokeScript.includes('adb shell rm -f "$WINDOW_XML_PATH"'));
  assert.ok(
    androidSmokeScript.includes(
      'if ! adb shell uiautomator dump "$WINDOW_XML_PATH"',
    ),
  );
  assert.ok(
    androidSmokeScript.includes(
      'adb shell cat "$WINDOW_XML_PATH" 2>/dev/null || true',
    ),
  );
  assert.ok(androidSmokeScript.includes("NATIVE_UI_READY"));
  assert.ok(androidSmokeScript.includes("for attempt in $(seq 1 20)"));
  assert.ok(androidSmokeScript.includes("recover_unresponsive_launcher()"));
  assert.ok(
    androidSmokeScript.includes(
      'recover_unresponsive_launcher "$WINDOW_XML" || true',
    ),
  );
  assert.ok(androidSmokeScript.includes("Pixel Launcher isn't responding"));
  assert.ok(
    androidSmokeScript.includes(
      'node.attrib.get("resource-id") != "android:id/aerr_close"',
    ),
  );
  assert.ok(
    androidSmokeScript.includes('adb shell input tap "$close_x" "$close_y"'),
  );
  assert.ok(
    androidSmokeScript.includes(
      'adb shell am start -W -n "$APP_ID/.MainActivity"',
    ),
  );
  assert.ok(androidSmokeScript.includes("catalog_content_ready"));
});

test("workflow de release Android depende de alterações nativas, não do teste do emulador", () => {
  const releasePathFilters = [
    ...androidWorkflow.matchAll(/^ {4}paths:\s*\n((?:^ {6}- .*\n)+)/gm),
  ]
    .map((match) => match[1])
    .join("\n");
  assert.ok(releasePathFilters.includes('"android/app/src/**"'));
  assert.ok(
    releasePathFilters.includes('".github/workflows/android-release.yml"'),
  );
  assert.ok(
    androidWorkflow.includes('      - "scripts/android-emulator-smoke.sh"') ===
      false,
  );
  assert.match(
    androidWorkflow,
    /run: node --test scripts\/platform-resilience\.node-test\.mjs/,
  );
  assert.match(androidSmokeWorkflow, /scripts\/android-emulator-smoke\.sh/);
});

test("Android tenta novamente automaticamente quando a conectividade validada retorna", () => {
  assert.match(android, /lastKnownOnlineState: Boolean\? = null/);
  assert.match(
    android,
    /connectionRestored = online && lastKnownOnlineState == false/,
  );
  assert.match(android, /if \(connectionRestored\)/);
  assert.match(android, /private fun retryCurrentPage\(\)/);
  assert.match(android, /onReceivedHttpError/);
  assert.match(
    android,
    /errorResponse != null\s+&&\s+errorResponse\.statusCode >= 400/,
  );
  assert.match(
    android,
    /if \(errorResponse\.statusCode >= 500\) \{[\s\S]*?setStatusWarning/,
  );
});

test("PWA limita a espera de navegação e volta ao cache em redes instáveis", () => {
  assert.match(serviceWorker, /editalradar-app-v10/);
  assert.match(serviceWorker, /(?:private|no-store|no-cache)/);
  assert.match(serviceWorker, /new AbortController\(\)/);
  assert.match(serviceWorker, /controller\.abort\(\), 4500/);
  assert.match(serviceWorker, /self\.clearTimeout\(timeoutId\)/);
  assert.match(
    serviceWorker,
    /exactPage \|\| appShell \|\| Response\.error\(\)/,
  );
});

test("falha de um recurso opcional não impede a atualização do service worker", () => {
  assert.ok(serviceWorker.includes("requiredShellUrls"));
  assert.ok(serviceWorker.includes("optionalShellUrls"));
  assert.match(
    serviceWorker,
    /Promise\.allSettled\([\s\S]*?optionalShellUrls\.map\(\(url\) => cachePublicAsset\(cache, url\)\)/,
  );
  assert.match(
    serviceWorker,
    /\[\.\.\.new Set\(assetPaths\)\]\.map\(\(url\) => cachePublicAsset\(cache, url\)\)/,
  );
  assert.ok(serviceWorker.includes("Keep the current worker"));
});

test("falha de cache não transforma uma resposta online válida em erro de navegação", () => {
  assert.match(
    serviceWorker,
    /cache\.put\(request, response\.clone\(\)\)\.catch\(\(\) => \{\}\)/,
  );
  assert.match(
    serviceWorker,
    /caches\.open\(CACHE_NAME\)\.then\(async \(cache\) =>/,
  );
});

test("PWA usa cache local em erros temporários do servidor", () => {
  assert.match(serviceWorker, /response\.status >= 500/);
  assert.match(serviceWorker, /response\.status === 408/);
  assert.match(serviceWorker, /response\.status === 429/);
  assert.match(serviceWorker, /exactPage \|\| appShell \|\| response/);
});

test("recursos estáticos pré-armazenados funcionam com cabeçalhos Origin diferentes", () => {
  assert.ok(
    serviceWorker.includes("cache.match(request, { ignoreVary: true })"),
  );
  assert.ok(serviceWorker.includes('CACHE_NAME = "editalradar-app-v10"'));
});

test("Android apresenta mensagens claras sem expor detalhes internos", () => {
  assert.ok(
    android.includes(
      "Sem conexão. Algumas informações já carregadas ainda podem estar disponíveis",
    ),
  );
  assert.ok(
    android.includes("Não foi possível estabelecer uma conexão segura"),
  );
  assert.doesNotMatch(
    android,
    /conteúdo em cache|Servidor temporariamente indisponível|Use links HTTPS/,
  );
});

test("assinatura de distribuição usa apenas a chave permanente recebida pelo ambiente seguro", () => {
  assert.match(androidGradle, /ANDROID_RELEASE_KEYSTORE_FILE/);
  assert.match(androidGradle, /ANDROID_RELEASE_STORE_PASSWORD/);
  assert.match(androidGradle, /ANDROID_RELEASE_KEY_ALIAS/);
  assert.match(androidGradle, /ANDROID_RELEASE_KEY_PASSWORD/);
  assert.match(
    androidGradle,
    /signingConfig = signingConfigs\.getByName\("release"\)/,
  );
  const versionCode = androidGradle.match(/^\s*versionCode = (\d+)$/m);
  const versionName = androidGradle.match(/^\s*versionName = ["']([^"']+)["']$/m);
  assert.ok(
    versionCode && Number(versionCode[1]) > 0,
    "versionCode deve ser um inteiro positivo",
  );
  assert.ok(
    versionName && /^\d+\.\d+\.\d+$/.test(versionName[1]),
    "versionName deve seguir semver simples",
  );
  assert.ok(versionCatalog.includes("androidx-activity-ktx"));
  assert.ok(versionCatalog.includes("androidx-fragment-ktx"));
  assert.ok(versionCatalog.includes("androidx-webkit"));
  assert.doesNotMatch(androidGradle, /storePassword\s*=\s*["'][^"']+["']/);
  assert.match(
    androidGradle,
    /compilerOptions \{[\s\S]*?jvmTarget\.set\(org\.jetbrains\.kotlin\.gradle\.dsl\.JvmTarget\.JVM_17\)/,
  );
});

test("GitHub Actions nunca publica APK de depuração como atualização pública", () => {
  assert.match(androidWorkflow, /Configure permanent Android signing key/);
  assert.match(androidWorkflow, /ANDROID_RELEASE_KEYSTORE_BASE64/);
  assert.match(androidWorkflow, /ANDROID_RELEASE_STORE_PASSWORD/);
  assert.match(androidWorkflow, /ANDROID_RELEASE_KEY_ALIAS/);
  assert.match(androidWorkflow, /ANDROID_RELEASE_KEY_PASSWORD/);
  assert.match(androidWorkflow, /gradle assembleRelease bundleRelease/);
  assert.ok(
    androidWorkflow.includes("Validate Android release lint on pull requests"),
  );
  assert.ok(
    androidWorkflow.includes(
      "run: gradle lintRelease --no-daemon --max-workers=2",
    ),
  );
  assert.match(androidWorkflow, /steps\.signing\.outputs\.ready == 'true'/);
  assert.match(androidWorkflow, /verification-only/);
  const lineBreak = String.fromCharCode(10);
  assert.ok(
    androidWorkflow.includes(
      "      - name: Configure permanent Android signing key" +
        lineBreak +
        "        if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'",
    ),
  );
  assert.ok(
    androidWorkflow.includes(
      "      - name: Validate Firebase Android configuration" +
        lineBreak +
        "        if: github.event_name != 'pull_request' && github.ref == 'refs/heads/main'",
    ),
  );
  assert.ok(
    androidWorkflow.includes("permissions:" + lineBreak + "  contents: read"),
  );
  assert.ok(androidWorkflow.includes("publish-release:"));
  assert.ok(
    androidWorkflow.includes(
      "permissions:" + lineBreak + "      contents: write",
    ),
  );
  assert.ok(!androidWorkflow.includes('      - "android/**"'));
  assert.ok(
    androidWorkflow.includes("Verify signed APK and AAB before publishing"),
  );
  assert.ok(androidWorkflow.includes("-name apksigner"));
  assert.ok(androidWorkflow.includes("jarsigner -verify"));
  assert.ok(androidWorkflow.includes("EXPECTED_ANDROID_SIGNER_SHA256"));
  assert.ok(
    androidWorkflow.includes(
      "6192a29e44539f63b525a9288f95fc98d6deb2f936cef50d624a228ca358595b",
    ),
  );
  assert.ok(androidWorkflow.includes("keytool -printcert -jarfile"));
  assert.ok(androidWorkflow.includes("AAB_SIGNER_SHA256"));
  assert.ok(androidWorkflow.includes("-name aapt"));
  assert.ok(androidWorkflow.includes('"$AAPT" dump badging "$APK_PATH"'));
  assert.ok(androidWorkflow.includes("targetSdkVersion"));
  assert.ok(androidWorkflow.includes("minSdk"));
  assert.ok(
    androidWorkflow.includes(
      "needs.android-build.outputs.release_ready == 'true'",
    ),
  );
  assert.ok(androidWorkflow.includes("uses: softprops/action-gh-release@v3"));
  assert.ok(androidWorkflow.includes("github.rest.repos.getReleaseByTag"));
  assert.ok(androidWorkflow.includes("release.draft"));
  assert.ok(androidWorkflow.includes("SHA256SUMS.txt"));
  assert.ok(androidWorkflow.includes('core.setOutput("exists", "true")'));
  assert.ok(androidWorkflow.includes("token: ${{ github.token }}"));
  assert.ok(androidWorkflow.includes("sha256sum --check SHA256SUMS.txt"));
  assert.ok(androidWorkflow.includes("actions/download-artifact@v8"));
});

test("falha temporária ao consultar atualização não bloqueia novas tentativas", () => {
  const maybeCheckBlock = android.slice(
    android.indexOf("    private fun maybeCheckForUpdates()"),
    android.indexOf("    private fun checkForUpdates(manual: Boolean)"),
  );
  assert.ok(!maybeCheckBlock.includes("putLong(LAST_UPDATE_CHECK_KEY"));
  const successStart = android.indexOf("result.onSuccess { release ->");
  const failureStart = android.indexOf("}.onFailure", successStart);
  const successBlock = android.slice(successStart, failureStart);
  assert.ok(successBlock.includes("if (!manual)"));
  assert.ok(
    successBlock.includes(
      "putLong(LAST_UPDATE_CHECK_KEY, System.currentTimeMillis())",
    ),
  );
  assert.ok(
    android.includes(
      "lastCheck > 0L && now >= lastCheck && now - lastCheck < AUTO_UPDATE_CHECK_INTERVAL_MS",
    ),
  );
});

test("atualizador nativo consulta apenas releases oficiais e evita downgrade", () => {
  assert.match(
    appUpdate,
    /^\s*private const val API_URL\s*=\s*\n\s*"https:\/\/api\.github\.com\/repos\/dagamavasco170-lang\/editalradar\/releases\/latest"\s*$/m,
  );
  assert.ok(appUpdate.includes('Regex("^android-v'));
  assert.ok(appUpdate.includes("versionCode <= installedVersionCode()"));
  assert.ok(appUpdate.includes('optBoolean("draft", true)'));
  assert.ok(appUpdate.includes('optBoolean("prerelease", true)'));
  assert.ok(appUpdate.includes("EditalRadar-Android-v"));
  assert.ok(appUpdate.includes("MAX_RELEASE_METADATA_BYTES = 512L * 1024L"));
  assert.ok(
    appUpdate.includes(
      "readBoundedText(connection, MAX_RELEASE_METADATA_BYTES)",
    ),
  );
  assert.ok(!appUpdate.includes("it.readText()"));
  assert.ok(appUpdate.includes("RejectedExecutionException"));
});

test("atualizador exige ativos publicados e confere o tamanho anunciado pela release", () => {
  assert.ok(appUpdate.includes('asset.optString("state") == "uploaded"'));
  assert.ok(appUpdate.includes('apkSizeBytes = asset.optLong("size", -1L)'));
  assert.ok(appUpdate.includes("apkSizeBytes !in 1L..MAX_APK_BYTES"));
  assert.ok(appUpdate.includes("downloaded != release.apkSizeBytes"));
  assert.ok(appUpdate.includes("declaredLength != release.apkSizeBytes"));
});

test("download do atualizador valida origem, redirects, tamanho e SHA-256", () => {
  assert.ok(appUpdate.includes("RELEASE_ASSET_PREFIX"));
  assert.ok(appUpdate.includes("release-assets.githubusercontent.com"));
  assert.ok(appUpdate.includes("objects.githubusercontent.com"));
  assert.ok(appUpdate.includes("MAX_APK_BYTES"));
  assert.ok(appUpdate.includes('MessageDigest.getInstance("SHA-256")'));
  assert.ok(appUpdate.includes("MessageDigest.isEqual"));
  assert.ok(appUpdate.includes("SHA256SUMS.txt"));
  assert.ok(appUpdate.includes("output.fd.sync()"));
});

test("atualizador valida pacote e versão antes de delegar assinatura ao Android", () => {
  assert.ok(appUpdate.includes("getPackageArchiveInfo"));
  assert.ok(
    appUpdate.includes("candidateInfo.packageName != appContext.packageName"),
  );
  assert.ok(
    appUpdate.includes("candidateVersionCode <= installedVersionCode()"),
  );
  assert.ok(appUpdate.includes("expectedRelease.versionCode"));
  assert.ok(appUpdate.includes("expectedRelease.versionName"));
  assert.ok(!appUpdate.includes("hasSameInstalledSignature"));
  assert.ok(
    android.includes("appUpdateManager.isValidUpdatePackage(apkFile, release)"),
  );
  assert.ok(android.includes("appUpdateManager.isValidUpdatePackage(apkFile)"));
  assert.ok(!android.includes("hasSameInstalledSignature"));
  assert.ok(
    android.includes(
      "PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)",
    ),
  );
  assert.ok(
    android.includes("session.commit(statusPendingIntent.intentSender)"),
  );
  const installCallbackBlock = android.slice(
    android.indexOf(
      "val callbackIntent = Intent(this, UpdateInstallReceiver::class.java)",
    ),
    android.indexOf("session.commit(statusPendingIntent.intentSender)"),
  );
  assert.match(
    installCallbackBlock,
    /val mutabilityFlag = PendingIntent\.FLAG_MUTABLE/,
  );
  assert.doesNotMatch(installCallbackBlock, /PendingIntent\.FLAG_IMMUTABLE/);
  assert.ok(android.includes(String.raw`append("\nCódigo do instalador:`));
  assert.ok(
    android.includes(
      String.raw`"\n\nSua versão atual e seus dados foram mantidos. "`,
    ),
  );
  assert.ok(
    android.includes("val installer = packageManager.packageInstaller"),
  );
  assert.ok(android.includes("Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES"));
  assert.ok(
    androidManifest.includes("android.permission.REQUEST_INSTALL_PACKAGES"),
  );
  assert.ok(androidManifest.includes('android:name=".UpdateInstallReceiver"'));
  assert.ok(updateReceiver.includes("STATUS_PENDING_USER_ACTION"));
  assert.ok(updateReceiver.includes("STATUS_FAILURE_CONFLICT"));
  assert.ok(updateReceiver.includes("EXTRA_STATUS_MESSAGE"));
  assert.ok(updateReceiver.includes("PENDING_FAILURE_STATUS_KEY"));
  assert.ok(updateReceiver.includes("userMessageForStatus"));
  assert.ok(updateReceiver.includes("SafeLogger.w("));
  assert.ok(!updateReceiver.includes("Log."));
  assert.ok(nativeYouTubePlayerActivity.includes("SafeLogger."));
  assert.ok(!nativeYouTubePlayerActivity.includes("Log."));
  assert.ok(android.includes("showPendingInstallFailureIfAny"));
  assert.ok(android.includes("Copiar detalhes"));
  assert.ok(android.includes("Mensagem do Android"));
  assert.ok(
    updateReceiver.includes("context.startActivity(confirmationIntent)"),
  );
});

test("tela do aplicativo permite verificar e acompanhar atualizações", () => {
  assert.ok(nativeHeader.includes('mutableStateOf("Atualizações")'));
  assert.ok(android.includes("onUpdate = { checkForUpdates(manual = true) }"));
  assert.ok(
    android.includes("AUTO_UPDATE_CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L"),
  );
  assert.ok(android.includes("Baixar e instalar"));
  assert.ok(android.includes("downloadProgressBar"));
  assert.ok(android.includes("Confirme a atualização na tela do Android"));
});

test("site mantém recursos de acessibilidade e safe areas móveis", () => {
  assert.match(styles, /\.skip-link/);
  assert.match(styles, /:focus-visible/);
  assert.match(styles, /prefers-reduced-motion:\s*reduce/);
  assert.match(styles, /forced-colors:\s*active/);
  assert.match(styles, /safe-area-inset-left/);
  assert.match(styles, /safe-area-inset-bottom/);
});

test("cabeçalho Compose Android adapta altura a fontes ampliadas e mantém acessibilidade", () => {
  assert.match(nativeHeader, /maxLines = 2/);
  assert.match(nativeHeader, /TextOverflow\.Ellipsis/);
  assert.match(nativeHeader, /heightIn\(min = 48\.dp\)/);
  assert.match(nativeHeader, /contentDescription = state\.updateDescription/);
  assert.match(nativeHeader, /clickable\(onClick = onRetry\)/);
  assert.ok(android.includes("val composeRoot = ComposeView(this)"));
  assert.ok(android.includes("EditalRadarNativeHeader("));
  assert.ok(android.includes("setContentView(composeRoot)"));
  assert.ok(android.includes("onUpdate = { checkForUpdates(manual = true) }"));
});
test("carregamento do WebView é exibido pelo Compose e acompanha progresso e recuperação", () => {
  assert.match(nativeHeader, /LinearProgressIndicator/);
  assert.match(nativeHeader, /state\.pageLoadProgress/);
  assert.match(nativeHeader, /state\.isPageLoading/);
  assert.match(nativeHeader, /contentDescription\s*=\s*"Carregando Cerne Concursos:/);
  assert.ok(
    android.includes(
      "nativeHeaderState.pageLoadProgress = newProgress.coerceIn(0, 100)",
    ),
  );
  assert.ok(
    android.includes("nativeHeaderState.isPageLoading = newProgress < 100"),
  );
  assert.ok(android.includes("nativeHeaderState.isPageLoading = true"));
  assert.ok(android.includes("nativeHeaderState.pageLoadProgress = 100"));
  assert.ok(!android.includes("private lateinit var progress: ProgressBar"));
  assert.ok(!android.includes("root.addView(progress"));
});
test("falhas de rede, HTTP, TLS e renderer encerram o indicador de carregamento do WebView", () => {
  const networkStart = android.indexOf("override fun onReceivedError(");
  const httpStart = android.indexOf(
    "override fun onReceivedHttpError(",
    networkStart,
  );
  const sslStart = android.indexOf(
    "override fun onReceivedSslError(",
    httpStart,
  );
  const rendererStart = android.indexOf(
    "private fun recoverFromRendererTermination(",
  );
  const appHomeStart = android.indexOf(
    "private fun appHomeUrl()",
    rendererStart,
  );
  assert.ok(
    networkStart >= 0 && httpStart > networkStart && sslStart > httpStart,
  );
  assert.ok(rendererStart >= 0 && appHomeStart > rendererStart);

  const networkHandler = android.slice(networkStart, httpStart);
  const httpHandler = android.slice(httpStart, sslStart);
  const sslHandler = android.slice(
    sslStart,
    android.indexOf("override fun onRenderProcessGone(", sslStart),
  );
  const rendererRecovery = android.slice(rendererStart, appHomeStart);
  for (const block of [networkHandler, httpHandler, sslHandler]) {
    assert.ok(block.includes("nativeHeaderState.pageLoadProgress = 100"));
    assert.ok(block.includes("nativeHeaderState.isPageLoading = false"));
  }
  assert.match(sslHandler, /failedUrl == view\?\.url/);
  assert.match(
    rendererRecovery,
    /if \(replacement == null\) \{[\s\S]*?pageLoadProgress = 100[\s\S]*?isPageLoading = false/,
  );
  assert.match(
    rendererRecovery,
    /catch \(error: Exception\) \{[\s\S]*?pageLoadProgress = 100[\s\S]*?isPageLoading = false/,
  );
});
test("atualizador Android limita notificações de progresso a mudanças de percentual", () => {
  const start = appUpdate.indexOf("private fun downloadReleaseApk(");
  const end = appUpdate.indexOf(
    "private fun openReleaseAssetConnection(",
    start,
  );
  const block = appUpdate.slice(start, end);
  assert.ok(block.includes("var lastReportedPercentage = Int.MIN_VALUE"));
  assert.ok(block.includes("if (percentage != lastReportedPercentage)"));
  assert.ok(block.includes("lastReportedPercentage = percentage"));
  assert.ok(block.includes("onProgress(100)"));
});

test("busca do destaque usa campo e botão em linhas próprias em celulares estreitos", () => {
  assert.match(styles, /grid-template-columns:22px minmax\(0,1fr\)/);
  assert.match(
    styles,
    /\.hero-search input\{[\s\S]*?height:44px;min-height:44px/,
  );
  assert.match(styles, /\.hero-search button\{[\s\S]*?min-height:46px/);
  assert.match(styles, /\.hero\{padding-bottom:22px\}/);
});

test("conteúdo móvel reserva espaço para a navegação inferior fixa", () => {
  assert.match(
    styles,
    /\.main\{padding-bottom:calc\(92px \+ env\(safe-area-inset-bottom, 0px\)\)\}/,
  );
});

test("diagnósticos do site e Android enviam erros com limites e filtros", () => {
  assert.match(clientTelemetry, /unhandledrejection/);
  assert.match(clientTelemetry, /resource_load_error/);
  assert.match(clientTelemetry, /console_error/);
  assert.match(clientTelemetry, /editalradar-native-diagnostic/);
  assert.match(clientTelemetry, /BATCH_SIZE = 5/);
  assert.match(clientTelemetry, /MAX_QUEUE = 30/);
  assert.match(diagnosticsFunction, /Rate limit reached/);
  assert.match(diagnosticsFunction, /catch \{[\s\S]*Diagnostic service unavailable/);
  assert.match(diagnosticsFunction, /Bearer\\s\+/);
  assert.match(diagnosticsFunction, /private_key/);
  assert.match(diagnosticsMigration, /char_length/);
  assert.match(diagnosticsMigration, /enable row level security/);
  assert.match(
    diagnosticsMigration,
    /revoke all on public\.app_diagnostics from anon, authenticated/,
  );
});

test("falhas de workflow monitorado criam issues sem duplicar", () => {
  assert.match(failureReporter, /workflow_run/);
  assert.match(failureReporter, /conclusion == 'failure'/);
  assert.match(failureReporter, /issues\.create/);
  assert.match(failureReporter, /\[CI falhou\]/);
  assert.match(failureReporter, /evitando duplicação/);
});

test("relatório Supabase suporta secret keys novas e JWT service_role legado", () => {
  assert.match(clientDiagnosticsSummary, /apikey: supabaseKey/);
  assert.match(clientDiagnosticsSummary, /startsWith\("sb_secret_"\)/);
  assert.match(
    clientDiagnosticsSummary,
    /headers\.Authorization = "Bearer " \+ supabaseKey/,
  );
  assert.match(clientDiagnosticsSummary, /legacy service_role JWTs/);
  assert.match(
    clientDiagnosticsSummary,
    /new URL\(process\.env\.SUPABASE_URL\)\.hostname\.split\("\."\)/,
  );
  assert.doesNotMatch(
    clientDiagnosticsSummary,
    /match\(\/https:\/\/\(\[\.\^\]\+\)/,
  );
});

test("GitHub recebe apenas métricas agregadas dos logs de cliente", () => {
  assert.match(clientDiagnosticsSummary, /SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(clientDiagnosticsSummary, /schedule/);
  assert.match(clientDiagnosticsSummary, /Eventos por plataforma/);
  assert.match(clientDiagnosticsSummary, /github\.rest\.issues\.create/);
  assert.match(
    clientDiagnosticsSummary,
    /sem mensagens, stack traces, IDs de usuário ou IP/,
  );
});
