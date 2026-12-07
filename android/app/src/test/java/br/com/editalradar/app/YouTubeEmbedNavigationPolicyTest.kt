package br.com.editalradar.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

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
    fun rejectsOtherOriginsAndUnsafeUrlShapes() {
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
                "Should reject $url",
                YouTubeEmbedNavigationPolicy.allowsFrameNavigation(url),
            )
        }
    }
}
