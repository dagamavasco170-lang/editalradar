package br.com.editalradar.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class YouTubeEmbedNavigationPolicyTest {
    @Test
    fun allowsOnlyThePrivacyEnhancedYouTubeEmbedOriginAndPath() {
        assertTrue(
            YouTubeEmbedNavigationPolicy.allowsFrameNavigation(
                "https://www.youtube-nocookie.com/embed/jotiPMGFOqo?playsinline=1&rel=0",
            ),
        )
        assertTrue(
            YouTubeEmbedNavigationPolicy.allowsFrameNavigation(
                "https://WWW.YOUTUBE-NOCOOKIE.COM:443/embed/jotiPMGFOqo",
            ),
        )
    }

    @Test
    fun allowsProviderSpecificNestedFrameRedirects() {
        val nestedFrameUrls =
            listOf(
                "https://www.youtube.com/s/player/example/base.js",
                "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://rr.googlevideo.com/videoplayback",
                "https://r1---sn-a5mekn6l.googlevideo.com/videoplayback",
                "https://i.ytimg.com/vi/jotiPMGFOqo/hqdefault.jpg",
                "https://s.ytimg.com/yts/jsbin/player.js",
                "https://www.google.com/recaptcha/api2/anchor",
                "https://www.gstatic.com/player/iframe.html",
            )

        nestedFrameUrls.forEach { url ->
            assertFalse(
                "Nested provider redirect must remain inside the iframe: $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(false, url),
            )
        }
    }

    @Test
    fun allowsTrustedEmbedAsMainFrameButBlocksTopLevelEscapes() {
        assertFalse(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = true,
                rawUrl = "https://www.youtube-nocookie.com/embed/jotiPMGFOqo?playsinline=1",
            ),
        )
        assertTrue(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = true,
                rawUrl = "https://www.youtube.com/watch?v=jotiPMGFOqo",
            ),
        )
        assertTrue(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = true,
                rawUrl = "https://example.com/",
            ),
        )
    }

    @Test
    fun rejectsUnsafeMainFrameEmbedUrlShapes() {
        val blockedUrls =
            listOf(
                "http://www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://www.youtube.com/embed/jotiPMGFOqo",
                "https://www.youtube-nocookie.com.evil.test/embed/jotiPMGFOqo",
                "https://user@www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://www.youtube-nocookie.com:444/embed/jotiPMGFOqo",
                "https://www.youtube-nocookie.com/watch?v=jotiPMGFOqo",
                "https://www.youtube-nocookie.com/embed/not-an-id",
                "javascript:alert(1)",
            )

        blockedUrls.forEach { url ->
            assertFalse(
                "Should reject main-frame embed URL $url",
                YouTubeEmbedNavigationPolicy.allowsFrameNavigation(url),
            )
        }
    }
}
