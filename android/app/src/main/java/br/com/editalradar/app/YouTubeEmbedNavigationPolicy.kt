package br.com.editalradar.app

import java.net.URI

internal object YouTubeEmbedNavigationPolicy {
    private val embedPath = Regex("^/embed/[A-Za-z0-9_-]{11}$")
    private val allowedSubframeDomains =
        setOf(
            "youtube.com",
            "youtube-nocookie.com",
            "googlevideo.com",
            "ytimg.com",
            "google.com",
            "gstatic.com",
        )

    /**
     * Keep the top-level document on the exact YouTube embed endpoint and
     * nested frames on the YouTube/Google hosts required by the official player.
     */
    fun shouldOverrideUrlLoading(
        isForMainFrame: Boolean,
        rawUrl: String,
    ): Boolean =
        if (isForMainFrame) {
            !allowsFrameNavigation(rawUrl)
        } else {
            !allowsSubframeNavigation(rawUrl)
        }

    fun allowsFrameNavigation(rawUrl: String): Boolean {
        val uri = parseSecureHttpsUri(rawUrl) ?: return false
        return uri.host.equals("www.youtube.com", ignoreCase = true) &&
            embedPath.matches(uri.rawPath ?: "")
    }

    fun allowsSubframeNavigation(rawUrl: String): Boolean {
        val uri = parseSecureHttpsUri(rawUrl) ?: return false
        val host = uri.host.lowercase()
        return allowedSubframeDomains.any { domain ->
            host == domain || host.endsWith(".$domain")
        }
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
