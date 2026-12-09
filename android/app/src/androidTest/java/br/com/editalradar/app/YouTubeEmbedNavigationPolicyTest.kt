package br.com.editalradar.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class YouTubeEmbedNavigationPolicyTest {
    @Test
    fun allowsOnlyTheStandardYouTubeAppEmbedOriginAndPath() {
        assertTrue(
            YouTubeEmbedNavigationPolicy.allowsFrameNavigation(
                "https://www.youtube.com/embed/jotiPMGFOqo?playsinline=1&rel=0",
            ),
        )
        assertTrue(
            YouTubeEmbedNavigationPolicy.allowsFrameNavigation(
                "https://WWW.YOUTUBE.COM:443/embed/jotiPMGFOqo",
            ),
        )
    }

    @Test
    fun allowsOnlyTrustedYouTubeAndGoogleSubframeHosts() {
        val allowedUrls =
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

        allowedUrls.forEach { url ->
            assertTrue(
                "Expected trusted nested frame to be allowed: $url",
                YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
            )
            assertFalse(
                "Trusted nested frame should not be overridden: $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(false, url),
            )
        }
    }

    @Test
    fun blocksUntrustedSubframeHostsAndUnsafeSchemes() {
        val blockedUrls =
            listOf(
                "https://example.com/player.html",
                "https://youtube.com.evil.test/player.js",
                "https://notyoutube.com/player.js",
                "https://googlevideo.com.evil.test/videoplayback",
                "https://ytimg.com.attacker.test/image.jpg",
                "http://www.youtube.com/s/player/example.js",
                "https://www.google.com:444/recaptcha",
                "javascript:alert(1)",
            )

        blockedUrls.forEach { url ->
            assertFalse(
                "Untrusted nested frame must be blocked: $url",
                YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
            )
            assertTrue(
                "Untrusted nested frame must be overridden: $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(false, url),
            )
        }
    }

    @Test
    fun allowsTrustedEmbedAsMainFrameButBlocksTopLevelEscapes() {
        assertFalse(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = true,
                rawUrl = "https://www.youtube.com/embed/jotiPMGFOqo?playsinline=1",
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
                "http://www.youtube.com/embed/jotiPMGFOqo",
                "https://youtube.com/embed/jotiPMGFOqo",
                "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://www.youtube.com.evil.test/embed/jotiPMGFOqo",
                "https://user@www.youtube.com/embed/jotiPMGFOqo",
                "https://www.youtube.com:444/embed/jotiPMGFOqo",
                "https://www.youtube.com/watch?v=jotiPMGFOqo",
                "https://www.youtube.com/embed/not-an-id",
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
