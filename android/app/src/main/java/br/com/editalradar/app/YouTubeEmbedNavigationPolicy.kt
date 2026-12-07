package br.com.editalradar.app

import java.net.URI

internal object YouTubeEmbedNavigationPolicy {
    private val embedPath = Regex("^/embed/[A-Za-z0-9_-]{11}$")

    fun allowsFrameNavigation(rawUrl: String): Boolean {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals("www.youtube-nocookie.com", ignoreCase = true) &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null &&
            embedPath.matches(uri.rawPath ?: "")
    }
}
