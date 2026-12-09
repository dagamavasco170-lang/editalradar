package br.com.editalradar.app

import java.net.URI

internal object YouTubeEmbedNavigationPolicy {
    private val embedPath = Regex("^/embed/[A-Za-z0-9_-]{11}$")

    /**
     * Keep the WebView's top-level document on the privacy-enhanced embed URL.
     * Do not filter nested-frame redirects: the official YouTube player uses
     * provider/CDN hosts that can change independently of the embed endpoint.
     */
    fun shouldOverrideUrlLoading(
        isForMainFrame: Boolean,
        rawUrl: String,
    ): Boolean = isForMainFrame && !allowsFrameNavigation(rawUrl)

    fun allowsFrameNavigation(rawUrl: String): Boolean {
        val uri = parseSecureHttpsUri(rawUrl) ?: return false
        return uri.host.equals("www.youtube-nocookie.com", ignoreCase = true) &&
            embedPath.matches(uri.rawPath ?: "")
    }

    private fun parseSecureHttpsUri(rawUrl: String): URI? {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return null
        if (!uri.scheme.equals("https", ignoreCase = true)) return null
        if (uri.host.isNullOrBlank()) return null
        if (uri.port != -1 && uri.port != 443) return null
        if (uri.userInfo != null) return null
        return uri
    }
}
