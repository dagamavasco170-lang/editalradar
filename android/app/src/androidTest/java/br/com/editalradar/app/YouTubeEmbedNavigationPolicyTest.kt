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
    fun allowsKnownYouTubePlayerAndMediaSubframeHosts() {
        val allowedUrls =
            listOf(
                "https://www.youtube.com/s/player/example/base.js",
                "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://rr.googlevideo.com/videoplayback",
                "https://r1---sn-a5mekn6l.googlevideo.com/videoplayback",
                "https://i.ytimg.com/vi/jotiPMGFOqo/hqdefault.jpg",
                "https://s.ytimg.com/yts/jsbin/player.js",
            )
    
            allowedUrls.forEach { url ->
                assertTrue(
                    "Should allow trusted player resource $url",
                    YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
                )
            assertFalse(
                "Should not override trusted player resource $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(false, url),
            )
        }
    }

    @Test
    fun blocksUntrustedSubframeHostsAndLookalikeDomains() {
        val blockedUrls =
            listOf(
                "https://example.com/player.html",
                "https://youtube.com.evil.example/player.js",
                "https://notyoutube.com/player.js",
                "https://googlevideo.com.evil.example/videoplayback",
                "https://ytimg.com.attacker.test/image.jpg",
                "https://youtube-nocookie.com@evil.example/embed/jotiPMGFOqo",
                "http://www.youtube.com/player.js",
                "https://www.youtube.com:444/player.js",
                "javascript:alert(1)",
                "data:text/html,hello",
            )
    
            blockedUrls.forEach { url ->
                assertFalse(
                    "Should reject subframe URL $url",
                    YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
                )
            assertTrue(
                "Should override untrusted subframe URL $url",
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
