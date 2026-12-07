package br.com.editalradar.app

import java.net.URI

internal object YouTubeEmbedNavigationPolicy {
    private val embedPath = Regex("^/embed/[A-Za-z0-9_-]{11}$")

    /**
     * YouTube's trusted embed runs its player in a nested frame and navigates
     * across YouTube/Google media hosts while loading playback resources.
     * Keep those frame navigations intact; only constrain top-level navigation.
     */
    fun shouldOverrideUrlLoading(
        isForMainFrame: Boolean,
        rawUrl: String,
    ): Boolean {
        if (!isForMainFrame) return false
        return !allowsFrameNavigation(rawUrl)
    }

    fun allowsFrameNavigation(rawUrl: String): Boolean {
        val uri = runCatching { URI(rawUrl) }.getOrNull() ?: return false
        return uri.scheme.equals("https", ignoreCase = true) &&
            uri.host.equals("www.youtube-nocookie.com", ignoreCase = true) &&
            (uri.port == -1 || uri.port == 443) &&
            uri.userInfo == null &&
            embedPath.matches(uri.rawPath ?: "")
    }
}
