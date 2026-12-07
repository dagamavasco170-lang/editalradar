package br.com.editalradar.app

import java.net.URI
import java.util.Locale

internal object YouTubeEmbedNavigationPolicy {
    private val embedPath = Regex("^/embed/[A-Za-z0-9_-]{11}$")

    // These are the host families used by the YouTube player for player code,
    // thumbnails and media delivery. Match a DNS label boundary, never a
    // textual suffix such as youtube.com.attacker.example.
    private val trustedSubframeHostSuffixes =
        setOf(
            "youtube.com",
            "youtube-nocookie.com",
            "googlevideo.com",
            "ytimg.com",
        )

    /**
     * The top-level frame must remain on the privacy-enhanced embed endpoint.
     * Nested frames may use only the YouTube player/media host families above.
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
        return uri.host.equals("www.youtube-nocookie.com", ignoreCase = true) &&
            embedPath.matches(uri.rawPath ?: "")
    }

    fun allowsSubframeNavigation(rawUrl: String): Boolean {
        val uri = parseSecureHttpsUri(rawUrl) ?: return false
        val host = uri.host.lowercase(Locale.ROOT).trimEnd('.')
        return trustedSubframeHostSuffixes.any { suffix ->
            host == suffix || host.endsWith(".$suffix")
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
