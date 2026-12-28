@file:Suppress("ktlint")

package br.com.editalradar.app

import br.com.editalradar.app.ui.theme.editalRadarTheme

import android.Manifest
import android.app.AlertDialog
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkCapabilities
import android.net.Uri
import android.net.http.SslError
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.view.ContextThemeWrapper
import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.CookieManager
import android.webkit.RenderProcessGoneDetail
import android.webkit.SslErrorHandler
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.SystemBarStyle
import androidx.activity.enableEdgeToEdge
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.safeDrawing
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.ComposeView
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.ui.viewinterop.AndroidView
import androidx.webkit.JavaScriptReplyProxy
import androidx.webkit.WebMessageCompat
import androidx.webkit.WebViewAssetLoader
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import br.com.editalradar.app.study.NativeStudyFocusScreen
import br.com.editalradar.app.study.NativeStudyQuestionRoute
import br.com.editalradar.app.study.NativeStudyVideoLessonsScreen
import br.com.editalradar.app.study.StudyQuestionRepository
import br.com.editalradar.app.study.StudyVideoLessonsRepository
import br.com.editalradar.app.study.WebViewStudyQuestionRepository
import br.com.editalradar.app.study.WebViewStudyVideoLessonsRepository
import com.google.firebase.FirebaseApp
import com.google.firebase.messaging.FirebaseMessaging
import java.io.File
import java.io.FileInputStream
import java.util.UUID
import org.json.JSONObject

internal fun restoredNativeRoute(savedRoute: String?): String =
    NativeAppDestination.entries.firstOrNull { it.route == savedRoute }?.route
        ?: NativeAppDestination.HOME.route

internal fun nativeRouteAfterWebNavigation(page: String): String? =
    NativeAppDestination.fromPage(page)?.route

internal const val GOOGLE_CALLBACK_PENDING_STATUS_MESSAGE =
    "Retorno do Google recebido. Aguardando confirmação da sessão..."

class MainActivity : ComponentActivity() {
    companion object {
        private const val HOME_URL = "https://dagamavasco170-lang.github.io/editalradar/"
        private const val HOME_HOST = "dagamavasco170-lang.github.io"
        private const val DEBUG_ASSET_HOST = "appassets.androidplatform.net"
        private const val DEBUG_ASSET_HOME_URL = "https://appassets.androidplatform.net/"
        private const val HOME_PATH = "/editalradar/"
        private const val MAX_OAUTH_CODE_CHARS = 4096
        private const val NOTIFICATION_CHANNEL_ID = "editalradar_updates"
        private const val MAX_NATIVE_MESSAGE_CHARS = 2_048
        private const val MAX_CATALOG_MESSAGE_CHARS = 32_768
        private const val MAX_STUDY_RESPONSE_CHARS = 32_768
        private const val AUTO_UPDATE_CHECK_INTERVAL_MS = 6L * 60L * 60L * 1000L
        private const val UPDATE_PREFERENCES = "editalradar_app_updates"
        private const val LAST_UPDATE_CHECK_KEY = "last_update_check"
        private const val PENDING_UPDATE_APK_KEY = "pending_update_apk"
        private const val NATIVE_UI_PREFERENCES = "editalradar_ui"
        private const val DARK_THEME_KEY = "dark_mode"
        private const val STATE_NATIVE_ROUTE = "native_selected_route"
        private const val STATE_NATIVE_FOCUS_VISIBLE = "native_study_focus_visible"
        private const val STATE_NATIVE_FOCUS_USER_ID = "native_study_focus_user_id"
        const val EXTRA_PUSH_URL = "br.com.editalradar.app.EXTRA_PUSH_URL"
    }

    private lateinit var webView: WebView
    private lateinit var nativeDashboardComposeView: ComposeView
    private lateinit var nativeCatalogComposeView: ComposeView
    private lateinit var nativeAccountComposeView: ComposeView
    private var nativeEmailPasswordAuth: NativeEmailPasswordAuth? = null
    private val nativeGoogleOAuthStatus = mutableStateOf("")
    private val nativeGoogleOAuthError = mutableStateOf(false)
    private val nativeDashboardSummary = mutableStateOf(NativeDashboardSummary())
    private val nativeCatalogPage = mutableStateOf(NativeCatalogPage())
    private val nativeContestDetail = mutableStateOf<NativeContestDetail?>(null)
    private val nativeCatalogDetailLoading = mutableStateOf(false)
    private val nativeCatalogRefreshKey = mutableStateOf(0)
    private var pendingNativeCatalogPageRequestId: String? = null
    private var pendingNativeCatalogDetailRequestId: String? = null
    private var pendingNativeCatalogPageTimeout: Runnable? = null
    private var pendingNativeCatalogDetailTimeout: Runnable? = null
    private val nativeStudyQuestionId = mutableStateOf<Long?>(null)
    private val nativeSelectedRoute = mutableStateOf("inicio")
    private val nativeDarkThemeEnabled = mutableStateOf(false)
    private val nativeStudyFocusVisible = mutableStateOf(false)
    private val nativeStudyFocusUserId = mutableStateOf<String?>(null)
    private val nativeStudyVideoLessonsVisible = mutableStateOf(false)
    private val nativeStudyVideoLessonsUserId = mutableStateOf<String?>(null)
    private var webViewAssetLoader: WebViewAssetLoader? = null
    private lateinit var webViewBackCallback: OnBackPressedCallback
    private lateinit var contentRoot: FrameLayout
    private lateinit var nativeHeaderState: NativeHeaderState
    private lateinit var appUpdateManager: AppUpdateManager
    private var availableUpdate: AppUpdateRelease? = null
    private var downloadDialog: AlertDialog? = null
    private var downloadProgressBar: ProgressBar? = null
    private var downloadProgressText: TextView? = null
    private var connectivityManager: ConnectivityManager? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var lastKnownOnlineState: Boolean? = null
    private var notificationPermissionRequestPending = false
    private lateinit var notificationPermissionLauncher: ActivityResultLauncher<String>
    private lateinit var updateInstallPermissionLauncher: ActivityResultLauncher<Intent>
    private var webPageReady = false
    private val pendingOAuthError = PendingOAuthError()
    private var pendingOAuthCode: String? = null
    private var nativeOAuthReplyProxy: JavaScriptReplyProxy? = null
    private var fcmTokenRequestInFlight = false
    private var pendingFcmTokenDelivery = false
    private var isDarkThemeEnabled = false
    private val studyBridgeHandler = Handler(Looper.getMainLooper())
    private val pendingStudyBridgeCallbacks = mutableMapOf<String, (JSONObject) -> Unit>()
    private val pendingStudyBridgeTimeouts = mutableMapOf<String, Runnable>()
    internal val studyQuestionRepository: StudyQuestionRepository by lazy {
        WebViewStudyQuestionRepository(::requestNativeStudyOperation)
    }
    internal val studyVideoLessonsRepository: StudyVideoLessonsRepository by lazy {
        WebViewStudyVideoLessonsRepository(::requestNativeStudyOperation)
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // Native Auth restores and refreshes only its isolated session; WebView auth is unchanged.
        nativeEmailPasswordAuth =
            NativeSupabaseClientProvider.createOrNull(applicationContext)?.let(::NativeEmailPasswordAuth)
        isDarkThemeEnabled = getSharedPreferences(NATIVE_UI_PREFERENCES, Context.MODE_PRIVATE)
            .getBoolean(DARK_THEME_KEY, false)
        setTheme(
            if (isDarkThemeEnabled) android.R.style.Theme_Material_NoActionBar
            else android.R.style.Theme_Material_Light_NoActionBar
        )
        val systemBarStyle = if (isDarkThemeEnabled) {
            SystemBarStyle.dark(Color.TRANSPARENT)
        } else {
            SystemBarStyle.light(Color.TRANSPARENT, Color.TRANSPARENT)
        }
        enableEdgeToEdge(
            statusBarStyle = systemBarStyle,
            navigationBarStyle = systemBarStyle
        )
        // Release lint requires Fragment 1.3+ with Activity Result; module pins 1.9.2.
        notificationPermissionLauncher = registerForActivityResult(
            ActivityResultContracts.RequestPermission()
        ) { granted ->
            notificationPermissionRequestPending = false
            dispatchNativeNotificationPermission(granted)
        }
        updateInstallPermissionLauncher = registerForActivityResult(
            ActivityResultContracts.StartActivityForResult()
        ) {
            resumePendingUpdateAfterPermission()
        }
        window.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
        nativeSelectedRoute.value =
            restoredNativeRoute(savedInstanceState?.getString(STATE_NATIVE_ROUTE))
        nativeStudyFocusVisible.value =
            savedInstanceState?.getBoolean(STATE_NATIVE_FOCUS_VISIBLE, false) == true
        nativeStudyFocusUserId.value =
            if (nativeStudyFocusVisible.value) {
                savedInstanceState?.getString(STATE_NATIVE_FOCUS_USER_ID)
                    ?.take(128)
                    ?.takeIf { it.isNotBlank() }
            } else {
                null
            }
        buildScreen()
        if (nativeSelectedRoute.value == NativeAppDestination.ACCOUNT.route) showNativeAccount()
        applyNativeTheme(isDarkThemeEnabled)
        configureBackNavigation()
        appUpdateManager = AppUpdateManager(this)
        configureNotifications()
        configureWebView()
        // Define o modo de cache antes da primeira navegação, inclusive em uma
        // abertura sem internet após o Android encerrar o processo do aplicativo.
        refreshConnectivity()

        val restoredWebState = savedInstanceState != null &&
            webView.restoreState(savedInstanceState) != null
        updateWebViewBackNavigation(webView.canGoBack())

        val authIntentHandled = handleAuthIntent(intent)
        dispatchPendingOAuthErrorIfReady()
        dispatchPendingOAuthCodeIfReady()
        if (!authIntentHandled) {
            val pushUrl = intent?.getStringExtra(EXTRA_PUSH_URL)
            if (!pushUrl.isNullOrBlank()) {
                webView.loadUrl(resolvePushUrl(pushUrl))
            } else if (!restoredWebState) {
                // Não deixa a tela em branco quando o estado anterior não puder ser restaurado.
                webView.loadUrl(appHomeUrl())
            }
        }
        maybeCheckForUpdates()
    }

    private fun buildScreen() {
        nativeHeaderState = NativeHeaderState()
        contentRoot = FrameLayout(this).apply {
            setBackgroundColor(if (isDarkThemeEnabled) Color.rgb(13, 22, 36) else Color.WHITE)
        }

        val initialWebView = SecureWebViewFactory.create(this)
        webView = initialWebView.apply {
            contentDescription = "Conteúdo do Cerne Concursos"
            setBackgroundColor(if (isDarkThemeEnabled) Color.rgb(13, 22, 36) else Color.WHITE)
        }
        contentRoot.addView(
            webView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        nativeDashboardComposeView = ComposeView(this).apply {
            visibility = View.GONE
            setContent {
                NativeDashboardScreen(
                    summary = nativeDashboardSummary.value,
                    darkTheme = nativeDarkThemeEnabled.value,
                    onOpenContests = { navigateNativeDestination(NativeAppDestination.CONTESTS) },
                    onOpenStudy = { navigateNativeDestination(NativeAppDestination.STUDY) },
                    onOpenFavorites = { navigateNativeDestination(NativeAppDestination.FAVORITES) }
                )
            }
        }
        contentRoot.addView(
            nativeDashboardComposeView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        nativeCatalogComposeView = ComposeView(this).apply {
            visibility = View.GONE
            setContent {
                NativeContestCatalogScreen(
                    page = nativeCatalogPage.value,
                    detail = nativeContestDetail.value,
                    detailLoading = nativeCatalogDetailLoading.value,
                    favoritesOnly = nativeSelectedRoute.value == NativeAppDestination.FAVORITES.route,
                    darkTheme = nativeDarkThemeEnabled.value,
                    refreshKey = nativeCatalogRefreshKey.value,
                    onRequestPage = ::requestNativeCatalogPage,
                    onOpenContest = ::requestNativeContestDetail,
                    onBackFromDetail = ::closeNativeContestDetail,
                    onOpenOfficialSource = ::openNativeOfficialSource,
                    onShareContest = ::shareNativeContest
                )
            }
        }
        contentRoot.addView(
            nativeCatalogComposeView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        nativeAccountComposeView = ComposeView(this).apply {
            visibility = View.GONE
            setContent {
                NativeEmailPasswordAuthScreen(
                    auth = nativeEmailPasswordAuth,
                    darkTheme = nativeDarkThemeEnabled.value,
                    googleOAuthStatus = nativeGoogleOAuthStatus.value,
                    googleOAuthError = nativeGoogleOAuthError.value,
                    onBack = { navigateNativeDestination(NativeAppDestination.HOME) },
                )
            }
        }
        contentRoot.addView(
            nativeAccountComposeView,
            FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT,
                ViewGroup.LayoutParams.MATCH_PARENT
            )
        )
        // Compose passa a controlar a hierarquia da tela; a WebView continua isolada
        // em um contêiner substituível até que cada fluxo legado seja portado.
        val composeRoot = ComposeView(this).apply {
            setBackgroundColor(if (isDarkThemeEnabled) Color.rgb(13, 22, 36) else Color.WHITE)
            setContent {
                editalRadarTheme(darkTheme = isDarkThemeEnabled) {
                    when {
                        nativeStudyFocusVisible.value -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.background),
                            ) {
                                LegacyWebViewScreen(
                                    content = contentRoot,
                                    modifier = Modifier.fillMaxSize(),
                                )
                                Column(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .windowInsetsPadding(WindowInsets.safeDrawing)
                                ) {
                                    MaterialTheme(
                                        colorScheme =
                                            if (nativeDarkThemeEnabled.value) {
                                                darkColorScheme()
                                            } else {
                                                lightColorScheme()
                                            },
                                    ) {
                                        NativeStudyFocusScreen(
                                            userId = nativeStudyFocusUserId.value,
                                            onBack = { closeNativeStudyQuestion() },
                                        )
                                    }
                                }
                            }
                        }
                        nativeStudyVideoLessonsVisible.value -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.background),
                            ) {
                                // Keep the WebView attached: native study repositories use
                                // its authenticated JavaScript bridge while Compose is visible.
                                LegacyWebViewScreen(
                                    content = contentRoot,
                                    modifier = Modifier.fillMaxSize(),
                                )
                                Column(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .windowInsetsPadding(WindowInsets.safeDrawing)
                                ) {
                                    MaterialTheme(
                                        colorScheme =
                                            if (nativeDarkThemeEnabled.value) {
                                                darkColorScheme()
                                            } else {
                                                lightColorScheme()
                                            },
                                    ) {
                                        NativeStudyVideoLessonsScreen(
                                            userId = nativeStudyVideoLessonsUserId.value,
                                            repository = studyVideoLessonsRepository,
                                            onBack = { closeNativeStudyQuestion() },
                                        )
                                    }
                                }
                            }
                        }
                        nativeStudyQuestionId.value != null -> {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.background),
                            ) {
                                // Keep the WebView attached: native study repositories use
                                // its authenticated JavaScript bridge while Compose is visible.
                                LegacyWebViewScreen(
                                    content = contentRoot,
                                    modifier = Modifier.fillMaxSize(),
                                )
                                Column(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .windowInsetsPadding(WindowInsets.safeDrawing)
                                ) {
                                    MaterialTheme(
                                        colorScheme =
                                            if (nativeDarkThemeEnabled.value) {
                                                darkColorScheme()
                                            } else {
                                                lightColorScheme()
                                            },
                                    ) {
                                        NativeStudyQuestionRoute(
                                            questionId = nativeStudyQuestionId.value!!,
                                            repository = studyQuestionRepository,
                                            onBack = { closeNativeStudyQuestion() },
                                        )
                                    }
                                }
                            }
                        }
                        else -> {
                            Column(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .windowInsetsPadding(WindowInsets.safeDrawing)
                            ) {
                                EditalRadarNativeHeader(
                                    state = nativeHeaderState,
                                    onRetry = { retryCurrentPage() },
                                    onUpdate = { checkForUpdates(manual = true) }
                                )
                                LegacyWebViewScreen(
                                    content = contentRoot,
                                    modifier = Modifier.weight(1f).fillMaxWidth()
                                )
                                NativeAppNavigationBar(
                                    selectedRoute = nativeSelectedRoute.value,
                                    darkTheme = nativeDarkThemeEnabled.value,
                                    onDestinationSelected = ::navigateNativeDestination
                                )
                            }
                        }
                    }
                }
            }
        }
        setContentView(composeRoot)
    }
    private fun maybeCheckForUpdates() {
        if (!isInternetAvailable()) return
        val preferences = getSharedPreferences(UPDATE_PREFERENCES, Context.MODE_PRIVATE)
        val lastCheck = preferences.getLong(LAST_UPDATE_CHECK_KEY, 0L)
        val now = System.currentTimeMillis()
        // A mudança manual do relógio não pode bloquear novas verificações.
        if (lastCheck > 0L && now >= lastCheck && now - lastCheck < AUTO_UPDATE_CHECK_INTERVAL_MS) return

        checkForUpdates(manual = false)
    }

    private fun checkForUpdates(manual: Boolean) {
        if (!isInternetAvailable()) {
            if (manual) {
                Toast.makeText(this, "Conecte-se à internet para verificar atualizações.", Toast.LENGTH_LONG).show()
            }
            return
        }

        nativeHeaderState.updateEnabled = false
        if (availableUpdate == null) nativeHeaderState.updateText = "Verificando…"

        appUpdateManager.checkForUpdate { result ->
            if (isFinishing || isDestroyed) return@checkForUpdate
            nativeHeaderState.updateEnabled = true

            result.onSuccess { release ->
                if (!manual) {
                    getSharedPreferences(UPDATE_PREFERENCES, Context.MODE_PRIVATE)
                        .edit()
                        .putLong(LAST_UPDATE_CHECK_KEY, System.currentTimeMillis())
                        .apply()
                }
                availableUpdate = release
                nativeHeaderState.updateText = if (release != null) "Atualizar" else "Atualizações"
                nativeHeaderState.updateDescription = if (release != null) {
                    "Atualização ${release.versionName} disponível. Toque para baixar."
                } else {
                    "Verificar atualizações do Cerne Concursos"
                }

                if (release != null) {
                    if (manual) showUpdatePrompt(release)
                } else if (manual) {
                    Toast.makeText(this, "Você já está usando a versão mais recente.", Toast.LENGTH_SHORT).show()
                }
            }.onFailure {
                nativeHeaderState.updateText = if (availableUpdate != null) "Atualizar" else "Atualizações"
                if (manual) {
                    Toast.makeText(this, "Não foi possível verificar agora. Tente novamente mais tarde.", Toast.LENGTH_LONG).show()
                }
            }
        }
    }

    private fun showUpdatePrompt(release: AppUpdateRelease) {
        val notes = release.releaseNotes.ifBlank { "Melhorias de estabilidade e segurança." }
        themedAlertDialogBuilder()
            .setTitle("Nova versão disponível")
            .setMessage("Cerne Concursos ${release.versionName}\n\n$notes")
            .setPositiveButton("Baixar e instalar") { _, _ -> downloadAndInstall(release) }
            .setNegativeButton("Mais tarde", null)
            .show()
    }

    private fun showDownloadProgress() {
        val content = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setPadding(dp(24), dp(8), dp(24), dp(16))
        }
        downloadProgressText = TextView(this).apply {
            text = "Preparando o download…"
            textSize = 14f
        }
        downloadProgressBar = ProgressBar(
            this,
            null,
            android.R.attr.progressBarStyleHorizontal
        ).apply {
            max = 100
            isIndeterminate = true
        }
        content.addView(downloadProgressText, LinearLayout.LayoutParams(-1, -2))
        content.addView(
            downloadProgressBar,
            LinearLayout.LayoutParams(-1, dp(18)).apply { topMargin = dp(16) }
        )

        downloadDialog = themedAlertDialogBuilder()
            .setTitle("Baixando atualização")
            .setView(content)
            .setCancelable(false)
            .create()
        downloadDialog?.show()
    }

    private fun downloadAndInstall(release: AppUpdateRelease) {
        nativeHeaderState.updateEnabled = false
        nativeHeaderState.updateText = "Baixando…"
        showDownloadProgress()

        appUpdateManager.downloadAndVerify(
            release = release,
            onProgress = { percentage ->
                if (isFinishing || isDestroyed) return@downloadAndVerify
                val bar = downloadProgressBar ?: return@downloadAndVerify
                if (percentage < 0) {
                    bar.isIndeterminate = true
                    downloadProgressText?.text = "Baixando atualização…"
                } else {
                    bar.isIndeterminate = false
                    bar.progress = percentage
                    downloadProgressText?.text = "Baixando atualização: $percentage%"
                }
            },
            onComplete = { result ->
                // O executor pode concluir o download depois que o Android recriar
                // ou encerrar a Activity. Não toque em Views/Dialog após esse ponto.
                if (isFinishing || isDestroyed) return@downloadAndVerify

                downloadDialog?.dismiss()
                downloadDialog = null
                downloadProgressBar = null
                downloadProgressText = null
                nativeHeaderState.updateEnabled = true
                nativeHeaderState.updateText = if (availableUpdate != null) "Atualizar" else "Atualizações"

                result.onSuccess { apkFile ->
                    if (!appUpdateManager.isValidUpdatePackage(apkFile, release)) {
                        apkFile.delete()
                        themedAlertDialogBuilder()
                            .setTitle("Atualização inválida")
                            .setMessage("O arquivo recebido não corresponde à versão oficial esperada. Nenhuma alteração foi feita no aplicativo.")
                            .setPositiveButton("Entendi", null)
                            .show()
                        return@onSuccess
                    }
                    installDownloadedUpdate(apkFile)
                }.onFailure {
                    Toast.makeText(this, "Não foi possível baixar a atualização. Tente novamente.", Toast.LENGTH_LONG).show()
                }
            }
        )
    }

    private fun installDownloadedUpdate(apkFile: File) {
        if (!apkFile.isFile || apkFile.length() <= 0L) {
            Toast.makeText(this, "O arquivo de atualização não está disponível. Tente baixar novamente.", Toast.LENGTH_LONG).show()
            return
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !packageManager.canRequestPackageInstalls()
        ) {
            getSharedPreferences(UPDATE_PREFERENCES, Context.MODE_PRIVATE)
                .edit()
                .putString(PENDING_UPDATE_APK_KEY, apkFile.absolutePath)
                .apply()

            themedAlertDialogBuilder()
                .setTitle("Permitir instalação")
                .setMessage("Para concluir a atualização, permita que o Cerne Concursos instale sua própria atualização. O Android mostrará essa autorização uma única vez.")
                .setPositiveButton("Abrir configurações") { _, _ ->
                    try {
                        val settingsIntent = Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:$packageName")
                        )
                        @Suppress("DEPRECATION")
                        updateInstallPermissionLauncher.launch(settingsIntent)
                    } catch (_: Exception) {
                        Toast.makeText(this, "Não foi possível abrir essa configuração.", Toast.LENGTH_LONG).show()
                    }
                }
                .setNegativeButton("Agora não", null)
                .show()
            return
        }

        commitApkInstall(apkFile)
    }

    private fun commitApkInstall(apkFile: File) {
        if (!appUpdateManager.isValidUpdatePackage(apkFile)) {
            Toast.makeText(this, "O arquivo de atualização não corresponde a uma versão válida. Baixe novamente.", Toast.LENGTH_LONG).show()
            return
        }

        var createdSessionId: Int? = null
        try {
            val parameters = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL).apply {
                setAppPackageName(packageName)
                setSize(apkFile.length())
            }
            // O PackageInstaller do Android valida a assinatura/cadeia de certificados
            // ao confirmar a sessão. Não duplicar essa validação com metadados do arquivo.
            val installer = packageManager.packageInstaller
            val sessionId = installer.createSession(parameters)
            createdSessionId = sessionId

            installer.openSession(sessionId).use { session ->
                FileInputStream(apkFile).use { input ->
                    session.openWrite("base.apk", 0L, apkFile.length()).use { output ->
                        input.copyTo(output, 64 * 1024)
                        session.fsync(output)
                    }
                }

                val callbackIntent = Intent(this, UpdateInstallReceiver::class.java).apply {
                    action = UpdateInstallReceiver.ACTION_INSTALL_STATUS
                }
                // PackageInstaller precisa acrescentar EXTRA_STATUS ao retorno.
                // Com targetSdk 36, o IntentSender de commit não pode ser imutável,
                // inclusive em aparelhos anteriores ao Android 12.
                val mutabilityFlag = PendingIntent.FLAG_MUTABLE
                val statusPendingIntent = PendingIntent.getBroadcast(
                    this,
                    sessionId,
                    callbackIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT or mutabilityFlag
                )
                session.commit(statusPendingIntent.intentSender)
            }

            nativeHeaderState.statusText = "Confirme a atualização na tela do Android."
        } catch (_: Exception) {
            createdSessionId?.let { sessionId ->
                runCatching { packageManager.packageInstaller.abandonSession(sessionId) }
            }
            Toast.makeText(this, "Não foi possível iniciar a instalação. Tente novamente.", Toast.LENGTH_LONG).show()
        }
    }

    private fun resumePendingUpdateAfterPermission() {
        val preferences = getSharedPreferences(UPDATE_PREFERENCES, Context.MODE_PRIVATE)
        val pendingPath = preferences.getString(PENDING_UPDATE_APK_KEY, null)
        preferences.edit().remove(PENDING_UPDATE_APK_KEY).apply()

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            packageManager.canRequestPackageInstalls() &&
            !pendingPath.isNullOrBlank()
        ) {
            val pendingFile = File(pendingPath)
            if (pendingFile.isFile && appUpdateManager.isValidUpdatePackage(pendingFile)) {
                commitApkInstall(pendingFile)
            } else {
                Toast.makeText(this, "O arquivo de atualização precisa ser baixado novamente.", Toast.LENGTH_LONG).show()
            }
        } else {
            Toast.makeText(this, "A autorização de instalação não foi concedida.", Toast.LENGTH_LONG).show()
        }
    }

    private fun configureWebView() {
        CookieManager.getInstance().setAcceptCookie(true)
        // O login Google abre no navegador do sistema; a WebView só precisa de cookies próprios.
        CookieManager.getInstance().setAcceptThirdPartyCookies(webView, false)
        WebView.setWebContentsDebuggingEnabled(
            applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        )

        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = false
            cacheMode = WebSettings.LOAD_DEFAULT
            loadsImagesAutomatically = true
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            setSupportZoom(false)
            builtInZoomControls = false
            javaScriptCanOpenWindowsAutomatically = false
            setSupportMultipleWindows(false)
            mediaPlaybackRequiresUserGesture = true
            allowFileAccess = false
            setAllowContentAccess(false)
            allowFileAccessFromFileURLs = false
            allowUniversalAccessFromFileURLs = false
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                safeBrowsingEnabled = true
            }
        }

        // Debug smoke builds may package this branch's Vite output. Release builds
        // continue to use the official HOME_URL origin.
        webViewAssetLoader = createDebugWebViewAssetLoader()
        configureNativeBridge()

        webView.webChromeClient = object : WebChromeClient() {
            override fun onProgressChanged(view: WebView?, newProgress: Int) {
                nativeHeaderState.pageLoadProgress = newProgress.coerceIn(0, 100)
                nativeHeaderState.isPageLoading = newProgress < 100
            }

            override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                if (consoleMessage.messageLevel() == ConsoleMessage.MessageLevel.ERROR) {
                    val source = consoleMessage.sourceId().substringAfterLast('/').take(100)
                    dispatchWebDiagnostic("error", "android_webview_console_error", "JavaScript error in $source:${consoleMessage.lineNumber()}")
                    val debugBuild = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
                    val safeDetails = if (debugBuild) {
                        consoleMessage.message()
                            .substringBefore('\n')
                            .replace(
                                Regex("(?i)(access_token|refresh_token|api[_-]?key|authorization)\\s*[:=]\\s*[^,\\s;]+"),
                                "$1=[redacted]"
                            )
                            .replace(
                                Regex("eyJ[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}\\.[A-Za-z0-9_-]{10,}"),
                                "[redacted-token]"
                            )
                            .take(180)
                    } else {
                        "JavaScript error"
                    }
                    SafeLogger.w(
                        "EditalRadarWebView",
                        "$safeDetails in $source:${consoleMessage.lineNumber()}"
                    )
                }
                return true
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldInterceptRequest(view: WebView, request: WebResourceRequest): WebResourceResponse? {
                return webViewAssetLoader?.shouldInterceptRequest(request.url)
                    ?: super.shouldInterceptRequest(view, request)
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                super.onPageStarted(view, url, favicon)
                if (view === webView) {
                    webPageReady = false
                    nativeOAuthReplyProxy = null
                    nativeHeaderState.pageLoadProgress = 0
                    nativeHeaderState.isPageLoading = true
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                super.onPageFinished(view, url)
                if (view === webView) {
                    nativeHeaderState.pageLoadProgress = 100
                    nativeHeaderState.isPageLoading = false
                    val isTrustedPage = !url.isNullOrBlank() &&
                        runCatching { isInternalAppUrl(Uri.parse(url)) }.getOrDefault(false)
                    webPageReady = false
                    updateWebViewBackNavigation(view.canGoBack())
                    if (isTrustedPage) verifyAppMounted(view)
                }
            }

        /**
         * A finished HTML navigation is not enough: the React bundle may still fail
         * before mounting. Only expose native callbacks after the actual app shell
         * exists, and give the user a clear retry action if startup never completes.
         */
        private fun verifyAppMounted(targetView: WebView, attempt: Int = 0) {
            if (targetView !== webView || isFinishing || isDestroyed) return

            targetView.evaluateJavascript(
                "Boolean(document.querySelector('.app-shell') && window.__EDITALRADAR_APP_READY__ === true)"
            ) { result ->
                if (targetView !== webView || isFinishing || isDestroyed) return@evaluateJavascript

                if (result == "true") {
                    webPageReady = true
                    dispatchPendingOAuthErrorIfReady()
                    dispatchPendingOAuthCodeIfReady()
                    val online = isInternetAvailable()
                    nativeHeaderState.statusText = if (online) "Cerne Concursos • pronto" else "Cerne Concursos • disponível offline"
                    nativeHeaderState.statusTextColor =
                        if (isDarkThemeEnabled) Color.rgb(229, 237, 248) else Color.WHITE
                    nativeHeaderState.statusBackgroundColor =
                        if (isDarkThemeEnabled) {
                            if (online) Color.rgb(27, 60, 55) else Color.rgb(66, 49, 29)
                        } else {
                            if (online) Color.rgb(24, 105, 87) else Color.rgb(154, 91, 29)
                        }
                    if (pendingFcmTokenDelivery) requestFcmToken()
                } else if (attempt < 10) {
                    targetView.postDelayed(
                        { verifyAppMounted(targetView, attempt + 1) },
                        1_000L
                    )
                } else {
                    webPageReady = false
                    setStatusWarning("O aplicativo não conseguiu iniciar. Toque aqui para tentar novamente.")
                    SafeLogger.w("EditalRadarWebView", "React app shell was not mounted after 10 checks")
                }
            }
        }

            override fun doUpdateVisitedHistory(view: WebView, url: String?, isReload: Boolean) {
                super.doUpdateVisitedHistory(view, url, isReload)
                if (view === webView) updateWebViewBackNavigation(view.canGoBack())
            }

            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val uri = request.url
                val scheme = uri.scheme?.lowercase()

                // Never allow content/file provider URIs to enter either frame.
                // The WebView setting is also disabled at construction time.
                if (scheme == "content" || scheme == "file") return true

                if (scheme == "editalradar") {
                    if (request.isForMainFrame && uri.host == "auth-callback") {
                        handleAuthIntent(Intent(Intent.ACTION_VIEW, uri))
                    }
                    return true
                }

                // Frames da aplicação permanecem na origem confiável. Frames externos
                // só podem navegar pelos hosts usados pelo player oficial do YouTube.
                // A ponte JavaScript nativa nunca fica disponível em frames externos.
                if (!request.isForMainFrame) {
                    if (isInternalAppUrl(uri)) return false
                    return YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                        isForMainFrame = false,
                        rawUrl = uri.toString()
                    )
                }

                if (isInternalAppUrl(uri)) return false

                val safeExternalLink = scheme == "https" &&
                    uri.host != null &&
                    uri.encodedUserInfo == null &&
                    (uri.port == -1 || uri.port == 443)
                val supportedAppLink = scheme == "tel" || scheme == "mailto"

                if (safeExternalLink || supportedAppLink) {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, uri))
                    } catch (_: Exception) {
                        nativeHeaderState.statusText = "Não foi possível abrir o link externo."
                    }
                } else {
                    nativeHeaderState.statusText = "Este link não pode ser aberto dentro do Cerne Concursos."
                }
                return true
            }

            override fun onReceivedError(
                view: WebView?,
                request: WebResourceRequest?,
                error: android.webkit.WebResourceError?
            ) {
                super.onReceivedError(view, request, error)
                if (request?.url?.host == HOME_HOST) {
                    val failedPath = request.url.path?.take(120).orEmpty()
                    SafeLogger.w(
                        "EditalRadarWebView",
                        "Resource load error ${error?.errorCode} at $failedPath; mainFrame=${request.isForMainFrame}"
                    )
                    dispatchWebDiagnostic("warn", "android_webview_load_error", "WebView load error ${error?.errorCode}; mainFrame=${request.isForMainFrame}")
                }
                if (request?.isForMainFrame == true) {
                    nativeHeaderState.pageLoadProgress = 100
                    nativeHeaderState.isPageLoading = false
                    if (!isInternetAvailable()) {
                        nativeHeaderState.statusText = "Sem conexão. Algumas informações já carregadas ainda podem estar disponíveis. Toque para tentar novamente."
                        nativeHeaderState.statusBackgroundColor = Color.rgb(154, 91, 29)
                        webView.settings.cacheMode = WebSettings.LOAD_CACHE_ELSE_NETWORK
                    } else {
                        setStatusWarning("Não foi possível abrir esta página agora. Toque para tentar novamente.")
                    }
                }
            }

            override fun onReceivedHttpError(
                view: WebView?,
                request: WebResourceRequest?,
                errorResponse: android.webkit.WebResourceResponse?
            ) {
                super.onReceivedHttpError(view, request, errorResponse)
                if (request?.url?.host == HOME_HOST &&
                    errorResponse != null &&
                    errorResponse.statusCode >= 400
                ) {
                    val failedPath = request.url.path?.take(120).orEmpty()
                    SafeLogger.w("EditalRadarWebView", "HTTP ${errorResponse.statusCode} at $failedPath")
                    dispatchWebDiagnostic("warn", "android_webview_http_error", "HTTP ${errorResponse.statusCode} on trusted page")
                }
                if (request?.isForMainFrame == true &&
                    errorResponse != null &&
                    errorResponse.statusCode >= 400
                ) {
                    nativeHeaderState.pageLoadProgress = 100
                    nativeHeaderState.isPageLoading = false
                    if (errorResponse.statusCode >= 500) {
                        setStatusWarning("Não foi possível atualizar agora. Toque para tentar novamente.")
                    }
                }
            }

            override fun onReceivedSslError(
                view: WebView?,
                handler: SslErrorHandler?,
                error: SslError?
            ) {
                // Nunca permite ignorar certificado inválido ou conexão TLS adulterada.
                handler?.cancel()
                val failedUrl = error?.url
                if (view === webView && !failedUrl.isNullOrBlank() && failedUrl == view?.url) {
                    nativeHeaderState.pageLoadProgress = 100
                    nativeHeaderState.isPageLoading = false
                }
                dispatchWebDiagnostic("error", "android_webview_ssl_error", "SSL certificate validation failed; connection blocked")
                setStatusWarning("Não foi possível estabelecer uma conexão segura. Tente novamente mais tarde.", severe = true)
            }

            @android.annotation.TargetApi(Build.VERSION_CODES.O)
            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail
            ): Boolean {
                dispatchWebDiagnostic("error", "android_webview_renderer_gone", "WebView renderer terminated; crashed=${detail.didCrash()}")
                return recoverFromRendererTermination(view, detail.didCrash())
            }
        }
    }

    /**
     * A WebView whose renderer has exited cannot be reused. Replace only the
     * affected instance and reopen the trusted app home, avoiding an immediate
     * retry of the page that may have caused a renderer crash.
     */
    private fun recoverFromRendererTermination(goneView: WebView, didCrash: Boolean): Boolean {
        val parent = goneView.parent as? ViewGroup
        val container = parent ?: if (::contentRoot.isInitialized) contentRoot else null
        val oldIndex = container?.indexOfChild(goneView) ?: -1
        val oldLayoutParams = goneView.layoutParams

        if (oldIndex >= 0) {
            container?.removeView(goneView)
        }

        runCatching { goneView.destroy() }

        if (goneView !== webView || isFinishing || isDestroyed || container == null) {
            SafeLogger.w("EditalRadarWebView", "Discarded terminated WebView; crashed=$didCrash")
            return true
        }

        val replacement: WebView? =
            try {
                val recreatedWebView = SecureWebViewFactory.create(this)
                // Reassert the policy locally as the renderer replacement is a new instance.
                recreatedWebView.settings.allowContentAccess = false
                recreatedWebView.contentDescription = "Conteúdo do Cerne Concursos"
                recreatedWebView.setBackgroundColor(
                    if (isDarkThemeEnabled) Color.rgb(13, 22, 36) else Color.WHITE
                )
                recreatedWebView
            } catch (error: Throwable) {
                SafeLogger.e("EditalRadarWebView", "Unable to configure replacement WebView", error)
                null
            }

        if (replacement == null) {
            nativeHeaderState.pageLoadProgress = 100
            nativeHeaderState.isPageLoading = false
            setStatusWarning("A página foi reiniciada, mas não pôde ser reaberta agora. Feche e abra o aplicativo novamente.")
            SafeLogger.w("EditalRadarWebView", "Could not recreate WebView after renderer termination")
            return true
        }

        webView = replacement
        webPageReady = false
        updateWebViewBackNavigation(canGoBack = false)
        val layoutParams = oldLayoutParams ?: FrameLayout.LayoutParams(-1, -1)
        val insertionIndex = if (oldIndex >= 0) {
            oldIndex.coerceIn(0, container.childCount)
        } else {
            container.childCount
        }
        container.addView(replacement, insertionIndex, layoutParams)

        nativeHeaderState.pageLoadProgress = 0
        nativeHeaderState.isPageLoading = true
        setStatusWarning("O Cerne Concursos precisou reiniciar uma página e já está se recuperando…")

        return try {
            configureWebView()
            replacement.loadUrl(appHomeUrl())
            SafeLogger.w("EditalRadarWebView", "Recreated WebView renderer; crashed=$didCrash")
            true
        } catch (error: Exception) {
            nativeHeaderState.pageLoadProgress = 100
            nativeHeaderState.isPageLoading = false
            nativeHeaderState.statusText = "Não foi possível reabrir o Cerne Concursos agora. Feche e abra o aplicativo novamente."
            SafeLogger.w("EditalRadarWebView", "WebView recovery initialization failed", error)
            true
        }
    }

    private fun appHomeUrl(): String =
        if (webViewAssetLoader != null) DEBUG_ASSET_HOME_URL else HOME_URL

    private fun createDebugWebViewAssetLoader(): WebViewAssetLoader? {
        val isDebuggable = applicationInfo.flags and ApplicationInfo.FLAG_DEBUGGABLE != 0
        if (!isDebuggable) return null

        return try {
            assets.open("www/index.html").use { }
            WebViewAssetLoader.Builder()
                .setDomain(DEBUG_ASSET_HOST)
                .addPathHandler("/", object : WebViewAssetLoader.PathHandler {
                    override fun handle(path: String): WebResourceResponse? {
                        val decoded = Uri.decode(path).trimStart('/').ifBlank { "index.html" }
                        val segments = decoded.split('/')
                        if (decoded.contains('\\') || segments.any { it == "." || it == ".." || it.isEmpty() }) {
                            return null
                        }
                        val mimeType = when (decoded.substringAfterLast('.', "").lowercase()) {
                            "html" -> "text/html"
                            "js", "mjs" -> "application/javascript"
                            "css" -> "text/css"
                            "json", "webmanifest" -> "application/json"
                            "svg" -> "image/svg+xml"
                            "png" -> "image/png"
                            "jpg", "jpeg" -> "image/jpeg"
                            "webp" -> "image/webp"
                            "gif" -> "image/gif"
                            "ico" -> "image/x-icon"
                            "woff" -> "font/woff"
                            "woff2" -> "font/woff2"
                            "ttf" -> "font/ttf"
                            "wasm" -> "application/wasm"
                            "txt" -> "text/plain"
                            else -> "application/octet-stream"
                        }
                        return try {
                            WebResourceResponse(mimeType, "UTF-8", assets.open("www/" + decoded))
                        } catch (_: Exception) {
                            null
                        }
                    }
                })
                .build()
        } catch (_: Exception) {
            null
        }
    }

    private fun isInternalAppUrl(uri: Uri): Boolean {
        if (uri.scheme?.lowercase() != "https" ||
            (uri.port != -1 && uri.port != 443) ||
            uri.encodedUserInfo != null
        ) return false

        val path = uri.path ?: return false
        if (webViewAssetLoader != null && uri.host.equals(DEBUG_ASSET_HOST, ignoreCase = true)) {
            return path.split('/').none { segment ->
                val decoded = Uri.decode(segment)
                decoded == "." || decoded == ".." || decoded.contains('\\')
            }
        }

        if (!uri.host.equals(HOME_HOST, ignoreCase = true)) return false
        if (path != HOME_PATH.trimEnd('/') && !path.startsWith(HOME_PATH)) return false
        return path.split('/').none { segment ->
            val decoded = Uri.decode(segment)
            decoded == "." || decoded == ".." || decoded.contains('\\')
        }
    }

    /**
     * Exposes native capabilities only to the official HTTPS origin. The callback
     * also rejects same-origin iframes because only the top-level app page may
     * request permissions, notifications, or an FCM token.
     */
    private fun configureNativeBridge() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER)) return

        try {
            val allowedOrigins = linkedSetOf("https://$HOME_HOST")
            if (webViewAssetLoader != null) allowedOrigins.add("https://$DEBUG_ASSET_HOST")
            WebViewCompat.addWebMessageListener(
                webView,
                "EditalRadarNative",
                allowedOrigins,
                object : WebViewCompat.WebMessageListener {
                    override fun onPostMessage(
                        view: WebView,
                        message: WebMessageCompat,
                        sourceOrigin: Uri,
                        isMainFrame: Boolean,
                        replyProxy: JavaScriptReplyProxy
                    ) {
                        if (view !== webView || !isMainFrame || !isTrustedNativeBridgeOrigin(sourceOrigin)) return
                        val payload = message.data ?: return
                        if (payload.length > MAX_STUDY_RESPONSE_CHARS) return
                        val action = runCatching { JSONObject(payload).optString("action") }.getOrNull() ?: return
                        val maxChars = when (action) {
                            "study_response" -> MAX_STUDY_RESPONSE_CHARS
                            "catalog_page", "catalog_detail" -> MAX_CATALOG_MESSAGE_CHARS
                            else -> MAX_NATIVE_MESSAGE_CHARS
                        }
                        if (payload.length > maxChars) return
                        if (action == "oauth_ready") {
                            nativeOAuthReplyProxy = replyProxy
                            dispatchPendingOAuthCodeIfReady()
                            return
                        }
                        handleNativeBridgeMessage(payload)
                    }
                }
            )
        } catch (_: Exception) {
            // Fail closed: never fall back to the legacy all-frames JavaScript interface.
        }
    }

    private fun isTrustedNativeBridgeOrigin(uri: Uri): Boolean {
        if (uri.scheme?.lowercase() != "https" ||
            (uri.port != -1 && uri.port != 443) ||
            uri.encodedUserInfo != null
        ) return false

        val host = uri.host ?: return false
        return host.equals(HOME_HOST, ignoreCase = true) ||
            (webViewAssetLoader != null && host.equals(DEBUG_ASSET_HOST, ignoreCase = true))
    }

    private fun dispatchWebDiagnostic(level: String, event: String, message: String) {
        if (!::webView.isInitialized || isFinishing || isDestroyed) return
        val payload = JSONObject().apply {
            put("level", level)
            put("event", event)
            put("message", message.take(240))
        }
        runOnUiThread {
            runCatching {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('editalradar-native-diagnostic',{detail:${payload.toString()}}))",
                    null
                )
            }
        }
    }
    private fun handleNativeBridgeMessage(rawMessage: String) {
        val message = try {
            JSONObject(rawMessage)
        } catch (_: Exception) {
            return
        }

        when (message.optString("action")) {
            "set_theme" -> applyNativeTheme(message.optString("theme") == "dark")
            "request_notification_permission" -> requestNativeNotificationPermission()
            "show_notification" -> {
                val title = message.optString("title", "Cerne Concursos")
                    .take(90).ifBlank { "Cerne Concursos" }
                val body = message.optString("message", "Há uma atualização no seu acompanhamento.")
                    .take(350).ifBlank { "Há uma atualização no seu acompanhamento." }
                val tag = message.optString("tag").take(96)
                    .ifBlank { System.currentTimeMillis().toString() }
                postNativeNotification(title, body, tag)
            }
            "request_fcm_token" -> requestFcmToken()
            "open_native_study_question" -> {
                val rawQuestionId = message.opt("questionId")
                if (rawQuestionId is Number) {
                    val questionId = rawQuestionId.toLong()
                    if (questionId > 0L && rawQuestionId.toDouble() == questionId.toDouble()) {
                        showNativeStudyQuestion(questionId)
                    }
                }
            }
            "open_native_study_video_lessons" -> {
                val userId = (message.opt("userId") as? String)?.take(128)?.takeIf { it.isNotBlank() }
                showNativeStudyVideoLessons(userId)
            }
            "open_native_study_focus" -> {
                val userId = (message.opt("userId") as? String)?.take(128)?.takeIf { it.isNotBlank() }
                showNativeStudyFocus(userId)
            }
            "navigation_state" -> {
                val page = message.optString("page")
                val nextRoute = nativeRouteAfterWebNavigation(page) ?: return
                nativeDashboardSummary.value = parseNativeDashboardSummary(message.optJSONObject("dashboard"))
                if (nativeAccountComposeView.visibility != View.VISIBLE) {
                    nativeSelectedRoute.value = nextRoute
                    val nativeStudyVisible =
                        nativeStudyQuestionId.value != null ||
                            nativeStudyVideoLessonsVisible.value ||
                            nativeStudyFocusVisible.value
                    if (!nativeStudyVisible) {
                        when (page) {
                            "inicio" -> showNativeDashboard()
                            "concursos", "favoritos" -> showNativeCatalog()
                            else -> {
                                hideNativeDashboard()
                                hideNativeCatalog()
                            }
                        }
                    }
                }
            }
            "catalog_page" -> {
                val requestId = message.optString("requestId").take(64)
                if (requestId.isNotBlank() && requestId == pendingNativeCatalogPageRequestId) {
                    nativeCatalogPage.value = NativeCatalogPayloadParser.parsePage(message)
                        .copy(isLoading = false, error = "")
                    pendingNativeCatalogPageRequestId = null
                    pendingNativeCatalogPageTimeout?.let(studyBridgeHandler::removeCallbacks)
                    pendingNativeCatalogPageTimeout = null
                }
            }
            "catalog_detail" -> {
                val requestId = message.optString("requestId").take(64)
                if (requestId.isNotBlank() && requestId == pendingNativeCatalogDetailRequestId) {
                    nativeContestDetail.value = NativeCatalogPayloadParser.parseDetail(message)
                    nativeCatalogDetailLoading.value = false
                    pendingNativeCatalogDetailRequestId = null
                    pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
                    pendingNativeCatalogDetailTimeout = null
                    if (nativeContestDetail.value == null) {
                        Toast.makeText(this, "Não foi possível abrir os detalhes deste concurso.", Toast.LENGTH_LONG).show()
                    }
                    updateWebViewBackNavigation(webView.canGoBack())
                }
            }
            "study_response" -> handleStudyBridgeResponse(message)
        }
    }

    internal fun requestNativeStudyOperation(
        action: String,
        payload: JSONObject,
        onResult: (JSONObject) -> Unit
    ): () -> Unit {
        val allowedActions =
            setOf(
                "get_question",
                "begin_answer_attempts",
                "check_answer",
                "record_answer_progress",
                "get_video_lessons",
                "load_video_lesson_progress",
                "save_video_lesson_progress",
                "search_video_lessons",
            )
        if (action !in allowedActions || !isTrustedWebPageReady()) {
            onResult(JSONObject().put("ok", false).put("error", "Sessão de estudo indisponível."))
            return {}
        }

        val requestId = UUID.randomUUID().toString()
        val detail = JSONObject()
            .put("requestId", requestId)
            .put("action", action)
            .put("payload", payload)
        val timeout = Runnable {
            pendingStudyBridgeCallbacks.remove(requestId)?.invoke(
                JSONObject().put("ok", false).put("error", "Tempo limite da operação de estudo excedido.")
            )
            pendingStudyBridgeTimeouts.remove(requestId)
        }
        pendingStudyBridgeCallbacks[requestId] = onResult
        pendingStudyBridgeTimeouts[requestId] = timeout
        studyBridgeHandler.postDelayed(timeout, 15_000L)

        val script = "window.dispatchEvent(new CustomEvent('editalradar:native-study-request'," +
            "{detail:$detail}));"
        postToTrustedWebPage(script)
        return {
            // Coroutine cancellation may run off the main thread; serialize bridge state changes.
            studyBridgeHandler.post {
                pendingStudyBridgeCallbacks.remove(requestId)
                pendingStudyBridgeTimeouts.remove(requestId)?.let(studyBridgeHandler::removeCallbacks)
            }
        }
    }

    private fun handleStudyBridgeResponse(message: JSONObject) {
        val requestId = message.optString("requestId")
        if (requestId.isBlank() || requestId.length > 64) return
        val callback = pendingStudyBridgeCallbacks.remove(requestId) ?: return
        pendingStudyBridgeTimeouts.remove(requestId)?.let(studyBridgeHandler::removeCallbacks)
        callback(message)
    }

    private fun navigateNativeDestination(destination: NativeAppDestination) {
        if (destination != NativeAppDestination.HOME &&
            destination != NativeAppDestination.ACCOUNT &&
            !isTrustedWebPageReady()
        ) return
        nativeSelectedRoute.value = destination.route
        nativeContestDetail.value = null
        nativeCatalogDetailLoading.value = false
        pendingNativeCatalogDetailRequestId = null
        pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
        pendingNativeCatalogDetailTimeout = null
        val targetHash = org.json.JSONObject.quote("#${destination.route}")
        when (destination) {
            NativeAppDestination.HOME -> showNativeDashboard()
            NativeAppDestination.CONTESTS, NativeAppDestination.FAVORITES -> showNativeCatalog()
            NativeAppDestination.ACCOUNT -> showNativeAccount()
            else -> {
                hideNativeDashboard()
                hideNativeCatalog()
            }
        }
        if (destination != NativeAppDestination.ACCOUNT && isTrustedWebPageReady()) {
            postToTrustedWebPage("window.location.hash = $targetHash;")
        }
    }

    private fun requestNativeCatalogPage(filters: NativeCatalogFilters, page: Int, favoritesOnly: Boolean) {
        if (!isTrustedWebPageReady()) {
            pendingNativeCatalogPageRequestId = null
            pendingNativeCatalogPageTimeout?.let(studyBridgeHandler::removeCallbacks)
            pendingNativeCatalogPageTimeout = null
            nativeCatalogPage.value = nativeCatalogPage.value.copy(
                isLoading = false,
                error = "Não foi possível conectar ao catálogo. Verifique sua conexão e tente novamente."
            )
            return
        }
        pendingNativeCatalogPageTimeout?.let(studyBridgeHandler::removeCallbacks)
        val requestId = UUID.randomUUID().toString()
        pendingNativeCatalogPageRequestId = requestId
        nativeCatalogPage.value = nativeCatalogPage.value.copy(isLoading = true, error = "")
        val timeout = Runnable {
            if (pendingNativeCatalogPageRequestId == requestId) {
                pendingNativeCatalogPageRequestId = null
                pendingNativeCatalogPageTimeout = null
                nativeCatalogPage.value = nativeCatalogPage.value.copy(
                    isLoading = false,
                    error = "O catálogo demorou para responder. Tente novamente."
                )
            }
        }
        pendingNativeCatalogPageTimeout = timeout
        studyBridgeHandler.postDelayed(timeout, 15_000L)
        val requestFilters = JSONObject()
            .put("query", filters.query.take(120))
            .put("nivel", filters.nivel.take(80))
            .put("esfera", filters.esfera.take(80))
            .put("estado", filters.estado.take(100))
            .put("localidade", filters.localidade.take(100))
            .put("situacao", filters.situacao.take(100))
            .put("ocultarPreliminares", filters.ocultarPreliminares)
            .put("sortMode", filters.sortMode.take(32))
        val detail = JSONObject()
            .put("requestId", requestId)
            .put("filters", requestFilters)
            .put("page", page.coerceIn(1, 100_000))
            .put("favoritesOnly", favoritesOnly)
        postToTrustedWebPage(
            "window.dispatchEvent(new CustomEvent('editalradar:native-catalog-query',{detail:$detail}));"
        )
    }

    private fun requestNativeContestDetail(rawId: String) {
        val id = rawId.trim().take(64)
        if (id.isBlank() || !isTrustedWebPageReady()) {
            Toast.makeText(this, "Detalhes indisponíveis no momento.", Toast.LENGTH_SHORT).show()
            return
        }
        pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
        val requestId = UUID.randomUUID().toString()
        pendingNativeCatalogDetailRequestId = requestId
        nativeContestDetail.value = null
        nativeCatalogDetailLoading.value = true
        val timeout = Runnable {
            if (pendingNativeCatalogDetailRequestId == requestId) {
                pendingNativeCatalogDetailRequestId = null
                pendingNativeCatalogDetailTimeout = null
                nativeCatalogDetailLoading.value = false
                Toast.makeText(this, "Os detalhes não responderam a tempo. Tente novamente.", Toast.LENGTH_LONG).show()
                updateWebViewBackNavigation(webView.canGoBack())
            }
        }
        pendingNativeCatalogDetailTimeout = timeout
        studyBridgeHandler.postDelayed(timeout, 15_000L)
        val detail = JSONObject().put("requestId", requestId).put("id", id)
        postToTrustedWebPage(
            "window.dispatchEvent(new CustomEvent('editalradar:native-catalog-detail-request',{detail:$detail}));"
        )
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun closeNativeContestDetail() {
        nativeContestDetail.value = null
        nativeCatalogDetailLoading.value = false
        pendingNativeCatalogDetailRequestId = null
        pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
        pendingNativeCatalogDetailTimeout = null
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun openNativeOfficialSource(rawUrl: String) {
        val trustedUrl = NativeOfficialSourcePolicy.trustedHttpsUrl(rawUrl)
        if (trustedUrl == null) {
            Toast.makeText(this, "Este endereço não é uma fonte oficial verificada.", Toast.LENGTH_LONG).show()
            return
        }
        try {
            val intent = Intent(Intent.ACTION_VIEW, Uri.parse(trustedUrl))
            startActivity(Intent.createChooser(intent, "Abrir fonte oficial"))
        } catch (_: Exception) {
            Toast.makeText(this, "Não foi possível abrir a fonte oficial neste dispositivo.", Toast.LENGTH_LONG).show()
        }
    }

    private fun shareNativeContest(detail: NativeContestDetail) {
        val shareIntent = Intent(Intent.ACTION_SEND).apply {
            type = "text/plain"
            putExtra(Intent.EXTRA_SUBJECT, "${detail.cargo} — Cerne Concursos")
            putExtra(Intent.EXTRA_TEXT, buildNativeContestShareText(detail, HOME_URL))
        }
        try {
            startActivity(Intent.createChooser(shareIntent, "Compartilhar concurso"))
        } catch (_: Exception) {
            Toast.makeText(this, "Não foi possível compartilhar este concurso.", Toast.LENGTH_LONG).show()
        }
    }

    private fun parseNativeDashboardSummary(payload: JSONObject?): NativeDashboardSummary {
        if (payload == null) return NativeDashboardSummary()
        val milestones = payload.optJSONArray("milestones")
        val parsedMilestones = buildList {
            if (milestones != null) {
                for (index in 0 until milestones.length()) {
                    val item = milestones.optJSONObject(index) ?: continue
                    val id = item.optString("id").take(160)
                    val label = item.optString("label").take(80)
                    val title = item.optString("title").take(180)
                    val organization = item.optString("organization").take(180)
                    val date = item.optString("date").take(40)
                    if (id.isNotBlank() && label.isNotBlank() && title.isNotBlank() && date.isNotBlank()) {
                        add(NativeDashboardMilestone(id, label, title, organization, date))
                    }
                }
            }
        }.take(3)
        return NativeDashboardSummary(
            catalogCount = payload.optInt("catalogCount", 0).coerceIn(0, 100_000),
            favoriteCount = payload.optInt("favoriteCount", 0).coerceIn(0, 100_000),
            completedTasks = payload.optInt("completedTasks", 0).coerceIn(0, 100),
            totalTasks = payload.optInt("totalTasks", 0).coerceIn(0, 100),
            milestones = parsedMilestones,
        )
    }

    private fun isNativeStudyScreenVisible(): Boolean =
        nativeStudyFocusVisible.value ||
            nativeStudyVideoLessonsVisible.value ||
            nativeStudyQuestionId.value != null

    private fun showNativeDashboard() {
        if (!::nativeDashboardComposeView.isInitialized || isNativeStudyScreenVisible()) return
        if (::nativeCatalogComposeView.isInitialized) nativeCatalogComposeView.visibility = View.GONE
        if (::nativeAccountComposeView.isInitialized) nativeAccountComposeView.visibility = View.GONE
        webView.visibility = View.GONE
        nativeDashboardComposeView.visibility = View.VISIBLE
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun showNativeCatalog() {
        if (!::nativeCatalogComposeView.isInitialized || isNativeStudyScreenVisible()) return
        nativeDashboardComposeView.visibility = View.GONE
        if (::nativeAccountComposeView.isInitialized) nativeAccountComposeView.visibility = View.GONE
        webView.visibility = View.GONE
        nativeCatalogComposeView.visibility = View.VISIBLE
        nativeCatalogRefreshKey.value += 1
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun showNativeAccount() {
        if (!::nativeAccountComposeView.isInitialized || isNativeStudyScreenVisible()) return
        nativeDashboardComposeView.visibility = View.GONE
        nativeCatalogComposeView.visibility = View.GONE
        webView.visibility = View.GONE
        nativeAccountComposeView.visibility = View.VISIBLE
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun hideNativeCatalog() {
        if (!::nativeCatalogComposeView.isInitialized) return
        nativeCatalogComposeView.visibility = View.GONE
        if (::nativeDashboardComposeView.isInitialized &&
            nativeDashboardComposeView.visibility != View.VISIBLE &&
            !isNativeStudyScreenVisible()
        ) {
            webView.visibility = View.VISIBLE
        }
    }

    private fun hideNativeDashboard() {
        if (!::nativeDashboardComposeView.isInitialized) return
        nativeDashboardComposeView.visibility = View.GONE
        if (::nativeAccountComposeView.isInitialized) nativeAccountComposeView.visibility = View.GONE
        // Capture the initialized WebView once so the explicit WebSettings call
        // is data-flow connected to the exact instance before any other use.
        val activeWebView = runCatching { webView }.getOrNull() ?: return
        activeWebView.getSettings().setAllowContentAccess(false)
        if (!isNativeStudyScreenVisible() &&
            (!::nativeCatalogComposeView.isInitialized || nativeCatalogComposeView.visibility != View.VISIBLE)
        ) {
            activeWebView.visibility = View.VISIBLE
        }
    }

    private fun showNativeStudyQuestion(questionId: Long) {
        if (!isTrustedWebPageReady()) return
        nativeStudyFocusVisible.value = false
        nativeStudyFocusUserId.value = null
        nativeStudyVideoLessonsVisible.value = false
        nativeStudyVideoLessonsUserId.value = null
        nativeStudyQuestionId.value = questionId
        nativeDashboardComposeView.visibility = View.GONE
        if (::nativeCatalogComposeView.isInitialized) nativeCatalogComposeView.visibility = View.GONE
        // Keep the authenticated bridge host attached and running behind Compose.
        webView.visibility = View.VISIBLE
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun showNativeStudyVideoLessons(userId: String?) {
        if (!isTrustedWebPageReady()) return
        nativeStudyFocusVisible.value = false
        nativeStudyFocusUserId.value = null
        nativeStudyQuestionId.value = null
        nativeStudyVideoLessonsUserId.value = userId
        nativeStudyVideoLessonsVisible.value = true
        nativeDashboardComposeView.visibility = View.GONE
        if (::nativeCatalogComposeView.isInitialized) nativeCatalogComposeView.visibility = View.GONE
        // Keep the authenticated bridge host attached and running behind Compose.
        webView.visibility = View.VISIBLE
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun showNativeStudyFocus(userId: String?) {
        if (!isTrustedWebPageReady()) return
        nativeStudyQuestionId.value = null
        nativeStudyVideoLessonsVisible.value = false
        nativeStudyVideoLessonsUserId.value = null
        nativeStudyFocusUserId.value = userId
        nativeStudyFocusVisible.value = true
        nativeDashboardComposeView.visibility = View.GONE
        if (::nativeCatalogComposeView.isInitialized) nativeCatalogComposeView.visibility = View.GONE
        webView.visibility = View.VISIBLE
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun closeNativeStudyQuestion() {
        if (!isNativeStudyScreenVisible()) return
        val closingVideoLessons = nativeStudyVideoLessonsVisible.value
        val closingFocus = nativeStudyFocusVisible.value
        nativeStudyQuestionId.value = null
        nativeStudyVideoLessonsVisible.value = false
        nativeStudyVideoLessonsUserId.value = null
        nativeStudyFocusVisible.value = false
        nativeStudyFocusUserId.value = null
        if (::webView.isInitialized) {
            if (closingVideoLessons) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('editalradar-native-video-lessons-closed'))",
                    null
                )
            }
            if (closingFocus) {
                webView.evaluateJavascript(
                    "window.dispatchEvent(new CustomEvent('editalradar-native-study-focus-closed'))",
                    null
                )
            }
            when (nativeSelectedRoute.value) {
                NativeAppDestination.HOME.route -> showNativeDashboard()
                NativeAppDestination.CONTESTS.route, NativeAppDestination.FAVORITES.route -> showNativeCatalog()
                else -> {
                    hideNativeDashboard()
                    hideNativeCatalog()
                    webView.visibility = View.VISIBLE
                }
            }
        }
        updateWebViewBackNavigation(::webView.isInitialized && webView.canGoBack())
    }

    private fun applyNativeTheme(dark: Boolean) {
        isDarkThemeEnabled = dark
        getSharedPreferences(NATIVE_UI_PREFERENCES, Context.MODE_PRIVATE)
            .edit()
            .putBoolean(DARK_THEME_KEY, dark)
            .apply()

        val background = if (dark) Color.rgb(13, 22, 36) else Color.WHITE
        val foreground = if (dark) Color.rgb(229, 237, 248) else Color.WHITE
        val statusBackground = if (dark) Color.rgb(27, 60, 55) else Color.rgb(24, 105, 87)
        val updateBackground = if (dark) Color.rgb(39, 65, 91) else Color.rgb(32, 75, 116)

        window.decorView.setBackgroundColor(background)
        if (::contentRoot.isInitialized) contentRoot.setBackgroundColor(background)
        if (::webView.isInitialized) webView.setBackgroundColor(background)
        if (::nativeHeaderState.isInitialized) {
            nativeDarkThemeEnabled.value = dark
            nativeHeaderState.statusTextColor = foreground
            nativeHeaderState.statusBackgroundColor = statusBackground
        }
        if (::nativeHeaderState.isInitialized) {
            nativeHeaderState.updateTextColor = foreground
            nativeHeaderState.updateBackgroundColor = updateBackground
        }
        if (::nativeHeaderState.isInitialized) {
            nativeHeaderState.pageLoadIndicatorColor =
                if (dark) Color.rgb(100, 190, 255) else Color.rgb(33, 151, 115)
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            window.statusBarColor = background
            var visibility = window.decorView.systemUiVisibility
            visibility = if (dark) {
                visibility and View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR.inv()
            } else {
                visibility or View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                visibility = if (dark) {
                    visibility and View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR.inv()
                } else {
                    visibility or View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR
                }
                window.navigationBarColor = background
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.isNavigationBarContrastEnforced = false
            }
            window.decorView.systemUiVisibility = visibility
        }
    }

    private fun themedAlertDialogBuilder(): AlertDialog.Builder {
        val dialogTheme = if (isDarkThemeEnabled) {
            android.R.style.Theme_Material_Dialog_Alert
        } else {
            android.R.style.Theme_Material_Light_Dialog_Alert
        }
        return AlertDialog.Builder(ContextThemeWrapper(this, dialogTheme))
    }

    private fun setStatusWarning(message: String, severe: Boolean = false) {
        nativeHeaderState.statusText = message
        nativeHeaderState.statusTextColor =
            if (isDarkThemeEnabled) Color.rgb(229, 237, 248) else Color.WHITE
        nativeHeaderState.statusBackgroundColor =
            when {
                isDarkThemeEnabled && severe -> Color.rgb(78, 43, 49)
                isDarkThemeEnabled -> Color.rgb(66, 49, 29)
                severe -> Color.rgb(154, 65, 45)
                else -> Color.rgb(154, 91, 29)
            }
    }

    private fun requestNativeNotificationPermission() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU ||
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        ) {
            dispatchNativeNotificationPermission(granted = true)
            return
        }

        if (notificationPermissionRequestPending) return
        notificationPermissionRequestPending = true
        try {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        } catch (_: Exception) {
            notificationPermissionRequestPending = false
            dispatchNativeNotificationPermission(granted = false)
        }
    }

    private fun requestFcmToken() {
        if (isFinishing || isDestroyed) return
        if (!isTrustedWebPageReady()) {
            pendingFcmTokenDelivery = true
            return
        }
        if (fcmTokenRequestInFlight) return
        if (FirebaseApp.getApps(this@MainActivity).isEmpty()) {
            dispatchFcmStatus(configured = false)
            return
        }

        pendingFcmTokenDelivery = false
        val cachedToken = getSharedPreferences("editalradar_push", Context.MODE_PRIVATE)
            .getString("fcm_token", null)
        if (!cachedToken.isNullOrBlank()) dispatchFcmToken(cachedToken)

        fcmTokenRequestInFlight = true
        try {
            FirebaseMessaging.getInstance().token
                .addOnCompleteListener { task ->
                    fcmTokenRequestInFlight = false
                    if (isFinishing || isDestroyed) return@addOnCompleteListener
                    if (!task.isSuccessful) {
                        dispatchFcmStatus(configured = true)
                        return@addOnCompleteListener
                    }
                    val token = task.result
                    if (token.isNullOrBlank()) {
                        dispatchFcmStatus(configured = true)
                        return@addOnCompleteListener
                    }
                    getSharedPreferences("editalradar_push", Context.MODE_PRIVATE)
                        .edit().putString("fcm_token", token).apply()
                    dispatchFcmToken(token)
                }
        } catch (_: Exception) {
            fcmTokenRequestInFlight = false
            dispatchFcmStatus(configured = false)
        }
    }

    private fun isTrustedWebPageReady(): Boolean {
        if (!::webView.isInitialized || !webPageReady || isFinishing || isDestroyed) return false
        val currentUri = webView.url?.let(Uri::parse) ?: return false
        return isInternalAppUrl(currentUri)
    }

    /**
     * Async native callbacks may outlive the page that requested them. Deliver only
     * while the current top-level WebView is still on the official, loaded app URL.
     */
    private fun postToTrustedWebPage(
        script: String,
        retryFcmTokenDelivery: Boolean = false
    ) {
        if (!isTrustedWebPageReady()) {
            if (retryFcmTokenDelivery) pendingFcmTokenDelivery = true
            return
        }

        val targetWebView = webView
        targetWebView.post {
            if (targetWebView !== webView || !isTrustedWebPageReady()) {
                if (retryFcmTokenDelivery) pendingFcmTokenDelivery = true
                return@post
            }
            targetWebView.evaluateJavascript(script, null)
            if (retryFcmTokenDelivery) pendingFcmTokenDelivery = false
        }
    }

    private fun dispatchNativeNotificationPermission(granted: Boolean) {
        val script = "window.dispatchEvent(new CustomEvent('editalradar:native-notification-permission'," +
            " {detail:{granted:$granted}}));"
        postToTrustedWebPage(script)
    }

    private fun configureNotifications() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val channel = NotificationChannel(
                NOTIFICATION_CHANNEL_ID,
                "Atualizações do Cerne Concursos",
                NotificationManager.IMPORTANCE_DEFAULT
            ).apply {
                description = "Avisos sobre concursos novos e atualizações dos favoritos"
            }
            getSystemService(NotificationManager::class.java).createNotificationChannel(channel)
        }
    }

    private fun postNativeNotification(title: String, message: String, tag: String) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) return

        val openAppIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pendingIntent = PendingIntent.getActivity(
            this,
            0,
            openAppIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val builder = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            Notification.Builder(this, NOTIFICATION_CHANNEL_ID)
        } else {
            Notification.Builder(this)
        }

        val notification = builder
            .setSmallIcon(R.drawable.ic_stat_editalradar)
            .setContentTitle(title)
            .setContentText(message)
            .setStyle(Notification.BigTextStyle().bigText(message))
            .setContentIntent(pendingIntent)
            .setAutoCancel(true)
            .build()

        val notificationId = tag.hashCode()
        val notificationManager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        notificationManager.notify(notificationId, notification)
    }

    private fun handleAuthIntent(source: Intent?): Boolean {
        val callbackIntent = source ?: return false
        val uri = callbackIntent.data ?: return false
        if (NativeSupabaseClientProvider.isNativeOAuthCallback(callbackIntent)) {
            // Only pass a validated native callback to Supabase Auth-kt.
            val nativeOAuthHandled =
                runCatching { NativeSupabaseClientProvider.handleDeeplink(callbackIntent) }
                    .getOrDefault(false)
            nativeGoogleOAuthStatus.value = ""
            nativeGoogleOAuthError.value = false
            if (
                !nativeOAuthHandled ||
                uri.getQueryParameter("error") != null ||
                uri.getQueryParameter("error_code") != null ||
                uri.getQueryParameter("code").isNullOrBlank()
            ) {
                nativeGoogleOAuthError.value = true
            } else {
                nativeGoogleOAuthStatus.value = GOOGLE_CALLBACK_PENDING_STATUS_MESSAGE
            }
            setIntent(Intent(this, MainActivity::class.java))
            return true
        }
        if (
            uri.scheme?.equals("editalradar", ignoreCase = true) != true ||
            uri.host?.equals("auth-callback", ignoreCase = true) != true ||
            uri.encodedUserInfo != null ||
            uri.port != -1 ||
            (uri.path.orEmpty().isNotEmpty() && uri.path != "/")
        ) return false

        val code = uri.getQueryParameter("code")
            ?.takeIf { it.isNotBlank() && it.length <= MAX_OAUTH_CODE_CHARS }
        pendingOAuthCode = code

        val currentUri = webView.url?.let(Uri::parse)
        if (currentUri == null || !isInternalAppUrl(currentUri)) {
            // Navega somente para a URL fixa do aplicativo; o código segue por evento.
            loadTrustedInternalPage()
        }

        if (code.isNullOrBlank()) {
            pendingOAuthError.enqueue()
        }
        return true
    }

    private fun loadTrustedInternalPage() {
        // O destino é fixo; nenhum URI recebido externamente controla a navegação.
        webView.loadUrl(appHomeUrl())
    }

    private fun dispatchPendingOAuthCodeIfReady() {
        if (!isTrustedWebPageReady()) return

        val replyProxy = nativeOAuthReplyProxy ?: return
        val payload = JSONObject()
            .put("type", "oauth_code")
            .put("code", pendingOAuthCode.orEmpty())
            .toString()
        try {
            replyProxy.postMessage(payload)
            pendingOAuthCode = null
        } catch (_: Exception) {
            nativeOAuthReplyProxy = null
            pendingOAuthError.enqueue()
        }
    }

    private fun dispatchPendingOAuthErrorIfReady() {
        if (!pendingOAuthError.isReady(isTrustedWebPageReady())) return
        val targetWebView = webView
        targetWebView.post {
            if (targetWebView !== webView || !isTrustedWebPageReady()) return@post
            targetWebView.evaluateJavascript(
                "window.dispatchEvent(new Event('editalradar:oauth-error'));"
            ) {
                pendingOAuthError.markDelivered()
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        val authIntentHandled = handleAuthIntent(intent)
        dispatchPendingOAuthErrorIfReady()
        dispatchPendingOAuthCodeIfReady()
        if (!authIntentHandled) {
            val pushUrl = intent.getStringExtra(EXTRA_PUSH_URL)
            if (!pushUrl.isNullOrBlank() && ::webView.isInitialized) {
                openPushDestination(pushUrl)
            }
        }
    }

    private fun openPushDestination(pushUrl: String) {
        nativeDashboardComposeView.visibility = View.GONE
        nativeAccountComposeView.visibility = View.GONE
        nativeCatalogComposeView.visibility = View.GONE
        nativeStudyQuestionId.value = null
        nativeStudyVideoLessonsVisible.value = false
        nativeStudyVideoLessonsUserId.value = null
        nativeContestDetail.value = null
        nativeCatalogDetailLoading.value = false
        pendingNativeCatalogDetailRequestId = null
        pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
        pendingNativeCatalogDetailTimeout = null

        webView.visibility = View.VISIBLE
        webView.loadUrl(resolvePushUrl(pushUrl))
        updateWebViewBackNavigation(webView.canGoBack())
    }

    private fun resolvePushUrl(value: String): String {
        val target = value.trim()
        if (target.isBlank() || target == "/") return appHomeUrl()

        val resolved = when {
            target.startsWith("//") -> return appHomeUrl()
            target == HOME_PATH.trimEnd('/') || target.startsWith(HOME_PATH) ->
                "https://$HOME_HOST$target"
            target.startsWith("/") -> appHomeUrl().trimEnd('/') + target
            else -> target
        }

        return try {
            val uri = Uri.parse(resolved)
            if (isInternalAppUrl(uri)) uri.toString() else appHomeUrl()
        } catch (_: Exception) {
            appHomeUrl()
        }
    }

    private fun dispatchFcmToken(token: String) {
        val safeToken = org.json.JSONObject.quote(token)
        val script = "window.dispatchEvent(new CustomEvent('editalradar:fcm-token',{detail:{token:$safeToken}}));"
        postToTrustedWebPage(script, retryFcmTokenDelivery = true)
    }

    private fun dispatchFcmStatus(configured: Boolean) {
        val script = "window.dispatchEvent(new CustomEvent('editalradar:fcm-status',{detail:{configured:$configured}}));"
        postToTrustedWebPage(script)
    }

    override fun onResume() {
        super.onResume()
        if (::webView.isInitialized) {
            webView.onResume()
            if (webPageReady) {
                // Refresh official questions after the WebView returns from the background.
                webView.evaluateJavascript(
                    "window.dispatchEvent(new Event('editalradar:refresh-questions'));",
                    null
                )
                // FCM may rotate its registration token while the app is backgrounded.
                // Re-dispatch it only after the trusted app page is ready to receive it.
                requestFcmToken()
            }
        }
        showPendingInstallFailureIfAny()
    }

    private fun showPendingInstallFailureIfAny() {
        if (isFinishing || isDestroyed) return

        val preferences = getSharedPreferences(UPDATE_PREFERENCES, Context.MODE_PRIVATE)
        if (!preferences.contains(UpdateInstallReceiver.PENDING_FAILURE_STATUS_KEY)) return

        val status = preferences.getInt(
            UpdateInstallReceiver.PENDING_FAILURE_STATUS_KEY,
            PackageInstaller.STATUS_FAILURE
        )
        val statusMessage = preferences.getString(
            UpdateInstallReceiver.PENDING_FAILURE_MESSAGE_KEY,
            ""
        ).orEmpty()
        val otherPackage = preferences.getString(
            UpdateInstallReceiver.PENDING_FAILURE_OTHER_PACKAGE_KEY,
            ""
        ).orEmpty()

        preferences.edit()
            .remove(UpdateInstallReceiver.PENDING_FAILURE_STATUS_KEY)
            .remove(UpdateInstallReceiver.PENDING_FAILURE_MESSAGE_KEY)
            .remove(UpdateInstallReceiver.PENDING_FAILURE_OTHER_PACKAGE_KEY)
            .apply()

        val versionName = runCatching {
            @Suppress("DEPRECATION")
            packageManager.getPackageInfo(packageName, 0).versionName
        }.getOrNull().orEmpty()
        val statusLabel = when (status) {
            PackageInstaller.STATUS_FAILURE_ABORTED -> "cancelada"
            PackageInstaller.STATUS_FAILURE_BLOCKED -> "bloqueada pelo Android"
            PackageInstaller.STATUS_FAILURE_CONFLICT -> "conflito com a instalação existente"
            PackageInstaller.STATUS_FAILURE_INVALID -> "arquivo rejeitado"
            PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "incompatibilidade com o aparelho"
            PackageInstaller.STATUS_FAILURE_STORAGE -> "armazenamento insuficiente"
            PackageInstaller.STATUS_FAILURE_TIMEOUT -> "tempo limite excedido"
            else -> "falha não especificada"
        }
        val diagnostic = buildString {
            append("Cerne Concursos Android ").append(versionName.ifBlank { "versão desconhecida" })
            append("\nCódigo do instalador: ").append(status)
            append("\nMotivo: ").append(statusLabel)
            if (statusMessage.isNotBlank()) append("\nMensagem do Android: ").append(statusMessage)
            if (otherPackage.isNotBlank()) append("\nPacote relacionado: ").append(otherPackage)
        }

        themedAlertDialogBuilder()
            .setTitle("A atualização não foi concluída")
            .setMessage(
                UpdateInstallReceiver.userMessageForStatus(status) +
                    "\n\nSua versão atual e seus dados foram mantidos. " +
                    "Você pode copiar os detalhes para nos ajudar a identificar a causa."
            )
            .setNeutralButton("Copiar detalhes") { _, _ ->
                val clipboard = getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
                clipboard.setPrimaryClip(ClipData.newPlainText("Diagnóstico da atualização", diagnostic))
                Toast.makeText(this, "Detalhes copiados. Cole-os aqui na conversa.", Toast.LENGTH_LONG).show()
            }
            .setPositiveButton("Fechar", null)
            .show()
    }

    override fun onPause() {
        if (::webView.isInitialized) webView.onPause()
        super.onPause()
    }

    override fun onStart() {
        super.onStart()
        registerNetworkMonitor()
    }

    override fun onStop() {
        unregisterNetworkMonitor()
        super.onStop()
    }

    private fun registerNetworkMonitor() {
        if (networkCallback != null) return
        connectivityManager = getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val callback = object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) = runOnUiThread { refreshConnectivity() }
            override fun onLost(network: Network) = runOnUiThread { refreshConnectivity() }
            override fun onCapabilitiesChanged(network: Network, capabilities: NetworkCapabilities) =
                runOnUiThread { refreshConnectivity() }
        }
        try {
            connectivityManager?.registerDefaultNetworkCallback(callback)
            networkCallback = callback
        } catch (_: Exception) {
            networkCallback = null
        }
        refreshConnectivity()
    }

    private fun unregisterNetworkMonitor() {
        val callback = networkCallback ?: return
        try {
            connectivityManager?.unregisterNetworkCallback(callback)
        } catch (_: Exception) {
            // O sistema pode já ter removido o callback.
        }
        networkCallback = null
    }

    private fun isInternetAvailable(): Boolean {
        val manager = connectivityManager
            ?: getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val network = manager.activeNetwork ?: return false
        val capabilities = manager.getNetworkCapabilities(network) ?: return false
        return capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET) &&
            capabilities.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
    }

    private fun refreshConnectivity() {
        val online = isInternetAvailable()
        val connectivityChanged = lastKnownOnlineState != online
        val connectionRestored = online && lastKnownOnlineState == false
        lastKnownOnlineState = online

        nativeHeaderState.statusText = if (online) {
            if (connectionRestored) "Conexão restabelecida • atualizando…" else "Cerne Concursos • conectado"
        } else {
            "Sem conexão. Algumas informações já carregadas ainda podem estar disponíveis. Toque para tentar novamente."
        }
        nativeHeaderState.statusTextColor = if (isDarkThemeEnabled) Color.rgb(229, 237, 248) else Color.WHITE
        nativeHeaderState.statusBackgroundColor =
            if (isDarkThemeEnabled) {
                if (online) Color.rgb(27, 60, 55) else Color.rgb(66, 49, 29)
            } else {
                if (online) Color.rgb(24, 105, 87) else Color.rgb(154, 91, 29)
            }

        if (::webView.isInitialized) {
            if (connectivityChanged) {
                // O WebView nem propaga o callback nativo para todos os eventos
                // de rede em todas as versões do Android. Notifica o React para
                // que a fila de sincronização seja retomada também no APK.
                val browserEvent = if (online) "online" else "offline"
                webView.post {
                    if (!isFinishing && !isDestroyed) {
                        webView.evaluateJavascript(
                            "window.dispatchEvent(new Event('$browserEvent'))",
                            null
                        )
                    }
                }
            }
            webView.settings.cacheMode = if (online) {
                WebSettings.LOAD_DEFAULT
            } else {
                WebSettings.LOAD_CACHE_ELSE_NETWORK
            }

            // Recupera automaticamente a tela que falhou durante uma queda de rede.
            if (connectionRestored) {
                maybeCheckForUpdates()
                webView.post {
                    if (isFinishing || isDestroyed || !isInternetAvailable()) return@post
                    val currentUri = webView.url?.let(Uri::parse)
                    if (currentUri != null && isInternalAppUrl(currentUri)) {
                        webView.reload()
                    } else {
                        webView.loadUrl(appHomeUrl())
                    }
                }
            }
        }
    }

    private fun retryCurrentPage() {
        if (!::webView.isInitialized) return
        webView.getSettings().setAllowContentAccess(false)
        webView.settings.cacheMode = if (isInternetAvailable()) {
            WebSettings.LOAD_DEFAULT
        } else {
            WebSettings.LOAD_CACHE_ELSE_NETWORK
        }
        val currentUri = webView.url?.let(Uri::parse)
        if (currentUri != null && isInternalAppUrl(currentUri)) {
            webView.reload()
        } else {
            webView.loadUrl(appHomeUrl())
        }
    }

    private fun dp(value: Int): Int =
        (value * resources.displayMetrics.density).toInt()

    override fun onSaveInstanceState(outState: Bundle) {
        outState.putString(STATE_NATIVE_ROUTE, nativeSelectedRoute.value)
        outState.putBoolean(STATE_NATIVE_FOCUS_VISIBLE, nativeStudyFocusVisible.value)
        nativeStudyFocusUserId.value?.let { userId ->
            outState.putString(STATE_NATIVE_FOCUS_USER_ID, userId.take(128))
        }
        if (::webView.isInitialized) webView.saveState(outState)
        super.onSaveInstanceState(outState)
    }

    private fun configureBackNavigation() {
        webViewBackCallback = object : OnBackPressedCallback(false) {
            override fun handleOnBackPressed() {
                if (isNativeStudyScreenVisible()) {
                    closeNativeStudyQuestion()
                } else if (
                    ::nativeAccountComposeView.isInitialized &&
                    nativeAccountComposeView.visibility == View.VISIBLE
                ) {
                    navigateNativeDestination(NativeAppDestination.HOME)
                } else if (
                    ::nativeCatalogComposeView.isInitialized &&
                    nativeCatalogComposeView.visibility == View.VISIBLE &&
                    (nativeContestDetail.value != null || nativeCatalogDetailLoading.value)
                ) {
                    closeNativeContestDetail()
                } else if (::webView.isInitialized && webView.canGoBack()) {
                    webView.goBack()
                } else {
                    // The callback is enabled only while WebView history exists.
                    // If history changes before dispatch, return control to Android.
                    isEnabled = false
                    finish()
                }
            }
        }
        onBackPressedDispatcher.addCallback(this, webViewBackCallback)
    }

    private fun updateWebViewBackNavigation(canGoBack: Boolean) {
        if (::webViewBackCallback.isInitialized) {
            webViewBackCallback.isEnabled = canGoBack ||
                isNativeStudyScreenVisible() ||
                (::nativeAccountComposeView.isInitialized && nativeAccountComposeView.visibility == View.VISIBLE) ||
                (::nativeCatalogComposeView.isInitialized &&
                    nativeCatalogComposeView.visibility == View.VISIBLE &&
                    (nativeContestDetail.value != null || nativeCatalogDetailLoading.value))
        }
    }

    override fun onDestroy() {
        // Invalida retornos assíncronos antes de liberar os recursos da Activity.
        webPageReady = false
        pendingOAuthCode = null
        nativeOAuthReplyProxy = null
        pendingFcmTokenDelivery = false
        fcmTokenRequestInFlight = false
        pendingNativeCatalogPageRequestId = null
        pendingNativeCatalogDetailRequestId = null
        pendingNativeCatalogPageTimeout?.let(studyBridgeHandler::removeCallbacks)
        pendingNativeCatalogDetailTimeout?.let(studyBridgeHandler::removeCallbacks)
        pendingNativeCatalogPageTimeout = null
        pendingNativeCatalogDetailTimeout = null
        pendingStudyBridgeTimeouts.values.forEach(studyBridgeHandler::removeCallbacks)
        pendingStudyBridgeTimeouts.clear()
        pendingStudyBridgeCallbacks.values.forEach { callback ->
            callback(JSONObject().put("ok", false).put("error", "Aplicativo encerrado."))
        }
        pendingStudyBridgeCallbacks.clear()

        if (::appUpdateManager.isInitialized) appUpdateManager.close()
        downloadDialog?.dismiss()
        downloadDialog = null
        downloadProgressBar = null
        downloadProgressText = null
        unregisterNetworkMonitor()

        if (::webView.isInitialized) {
            val retiringWebView = webView
            // Android exige desanexar a WebView da hierarquia antes de destroy().
            (retiringWebView.parent as? ViewGroup)?.removeView(retiringWebView)
            retiringWebView.stopLoading()
            retiringWebView.clearHistory()
            retiringWebView.destroy()
        }
        super.onDestroy()
    }
}

@Composable
private fun LegacyWebViewScreen(
    content: View,
    modifier: Modifier = Modifier
) {
    AndroidView(
        factory = { content },
        modifier = modifier
    )
}
