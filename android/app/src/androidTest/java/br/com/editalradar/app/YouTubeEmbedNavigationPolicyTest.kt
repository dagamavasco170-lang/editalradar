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
    fun allowsNestedYouTubePlaybackNavigationButBlocksTopLevelEscapes() {
        assertFalse(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = false,
                rawUrl = "https://www.youtube.com/s/player/example/base.js",
            ),
        )
        assertFalse(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = false,
                rawUrl = "https://rr.googlevideo.com/videoplayback",
            ),
        )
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
