package br.com.editalradar.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class YouTubeEmbedNavigationPolicyTest {
    @Test
    fun mainFrameAllowsOnlySecureOfficialEmbedEndpoint() {
        listOf(
            "https://www.youtube.com/embed/jotiPMGFOqo",
            "https://www.youtube.com/embed/jotiPMGFOqo?enablejsapi=1",
            "https://www.youtube.com/embed/jotiPMGFOqo?playsinline=1&rel=0",
            "https://www.youtube.com:443/embed/jotiPMGFOqo",
            "https://WWW.YOUTUBE.COM:443/embed/jotiPMGFOqo",
        ).forEach { url ->
            assertTrue(
                "Expected official embed endpoint: $url",
                YouTubeEmbedNavigationPolicy.allowsFrameNavigation(url),
            )
        }

        listOf(
            "http://www.youtube.com/embed/jotiPMGFOqo",
            "https://youtube.com/embed/jotiPMGFOqo",
            "https://m.youtube.com/embed/jotiPMGFOqo",
            "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
            "https://www.youtube.com/watch?v=jotiPMGFOqo",
            "https://www.youtube.com/embed/jotiPMGFOqo/extra",
            "https://www.youtube.com/embed/not-an-id",
            "https://www.youtube.com.evil.example/embed/jotiPMGFOqo",
            "https://www.youtube.com:444/embed/jotiPMGFOqo",
            "https://user@www.youtube.com/embed/jotiPMGFOqo",
            "javascript:alert(1)",
            "not a URL",
        ).forEach { url ->
            assertFalse(
                "Main frame must reject $url",
                YouTubeEmbedNavigationPolicy.allowsFrameNavigation(url),
            )
        }
    }

    @Test
    fun subframesAllowOnlyHttpsOnOfficialYouTubeAndGoogleDomains() {
        val allowedUrls =
            listOf(
                "https://youtube.com/player",
                "https://www.youtube.com/s/player",
                "https://www.youtube.com/s/player/example/base.js",
                "https://youtube-nocookie.com/embed",
                "https://www.youtube-nocookie.com/embed/jotiPMGFOqo",
                "https://r1.googlevideo.com/videoplayback",
                "https://rr.googlevideo.com/videoplayback",
                "https://r1---sn-a5mekn6l.googlevideo.com/videoplayback",
                "https://i.ytimg.com/vi/jotiPMGFOqo/hqdefault.jpg",
                "https://s.ytimg.com/yts/jsbin/player.js",
                "https://www.google.com/recaptcha/api.js",
                "https://www.google.com/recaptcha/api2/anchor",
                "https://fonts.gstatic.com/s/roboto.woff2",
                "https://www.gstatic.com/player/iframe.html",
            )

        allowedUrls.forEach { url ->
            assertTrue(
                "Expected official subframe resource: $url",
                YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
            )
            assertFalse(
                "Trusted nested frame should not be overridden: $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                    isForMainFrame = false,
                    rawUrl = url,
                ),
            )
        }

        val blockedUrls =
            listOf(
                "http://www.youtube.com/player",
                "https://notyoutube.com/player",
                "https://youtube.com.evil.example/player",
                "https://evilgooglevideo.com/resource",
                "https://googlevideo.com.evil.example/resource",
                "https://ytimg.com.attacker.test/image.jpg",
                "https://www.google.com:444/recaptcha",
                "https://user@www.youtube.com/player",
                "file:///android_asset/player.html",
                "data:text/html,player",
                "javascript:alert(1)",
                "not a URL",
            )

        blockedUrls.forEach { url ->
            assertFalse(
                "Subframe must reject $url",
                YouTubeEmbedNavigationPolicy.allowsSubframeNavigation(url),
            )
            assertTrue(
                "Untrusted nested frame must be overridden: $url",
                YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                    isForMainFrame = false,
                    rawUrl = url,
                ),
            )
        }
    }

    @Test
    fun navigationOverrideBlocksUntrustedMainFrameAndAllowsOfficialEmbed() {
        assertFalse(
            YouTubeEmbedNavigationPolicy.shouldOverrideUrlLoading(
                isForMainFrame = true,
                rawUrl = "https://www.youtube.com/embed/jotiPMGFOqo",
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
}
