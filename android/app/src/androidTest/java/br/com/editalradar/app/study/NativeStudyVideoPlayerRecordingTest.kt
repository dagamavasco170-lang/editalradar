package br.com.editalradar.app.study

import android.view.View
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.widget.FrameLayout
import androidx.compose.ui.platform.ComposeView
import androidx.compose.ui.test.assertIsDisplayed
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import br.com.editalradar.app.MainActivity
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.util.concurrent.atomic.AtomicInteger

@RunWith(AndroidJUnit4::class)
class NativeStudyVideoPlayerRecordingTest {
    @get:Rule
    val composeRule = createAndroidComposeRule<MainActivity>()

    @Test
    fun fullscreenEntryExitRestoresSystemUiAndRejectsDuplicateViews() {
        composeRule.activity.runOnUiThread {
            val activity = composeRule.activity
            val window = activity.window
            val decor = window.decorView as ViewGroup
            val originalVisibility = View.SYSTEM_UI_FLAG_LAYOUT_STABLE
            window.decorView.systemUiVisibility = originalVisibility
            val hadFullscreenFlag =
                (window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0
            val controller = YouTubeFullscreenController(activity)
            val hiddenCallbacks = AtomicInteger()
            val fullscreenView = FrameLayout(activity)
            val duplicateView = FrameLayout(activity)
            val callback =
                object : WebChromeClient.CustomViewCallback {
                    override fun onCustomViewHidden() {
                        hiddenCallbacks.incrementAndGet()
                    }
                }

            assertTrue(controller.show(fullscreenView, callback))
            assertEquals(decor, fullscreenView.parent)
            assertTrue(
                (window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0,
            )
            assertTrue(
                window.decorView.systemUiVisibility and View.SYSTEM_UI_FLAG_FULLSCREEN != 0,
            )

            assertFalse(controller.show(duplicateView, callback))
            assertEquals(1, hiddenCallbacks.get())
            assertEquals(null, duplicateView.parent)

            controller.hide()
            assertEquals(null, fullscreenView.parent)
            assertEquals(2, hiddenCallbacks.get())
            assertEquals(originalVisibility, window.decorView.systemUiVisibility)
            assertEquals(
                hadFullscreenFlag,
                window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN != 0,
            )
            controller.hide()
            assertEquals(2, hiddenCallbacks.get())
        }
    }

    @Test
    fun disposingActiveFullscreenViewRestoresWindowAndNotifiesOnce() {
        composeRule.activity.runOnUiThread {
            val activity = composeRule.activity
            val window = activity.window
            val originalVisibility = window.decorView.systemUiVisibility
            val hadFullscreenFlag =
                window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN != 0
            val controller = YouTubeFullscreenController(activity)
            val hiddenCallbacks = AtomicInteger()
            val fullscreenView = FrameLayout(activity)
            val callback =
                object : WebChromeClient.CustomViewCallback {
                    override fun onCustomViewHidden() {
                        hiddenCallbacks.incrementAndGet()
                    }
                }

            assertTrue(controller.show(fullscreenView, callback))
            assertNotNull(fullscreenView.parent)
            controller.dispose()

            assertEquals(null, fullscreenView.parent)
            assertEquals(1, hiddenCallbacks.get())
            assertEquals(originalVisibility, window.decorView.systemUiVisibility)
            assertEquals(
                hadFullscreenFlag,
                (window.attributes.flags and WindowManager.LayoutParams.FLAG_FULLSCREEN) != 0,
            )
            controller.dispose()
            assertEquals(1, hiddenCallbacks.get())
        }
    }

    @Test
    fun capturesSelectedVideoLessonPlayerForDiagnostics() {
        // MainActivity installs its own native/Compose content during onCreate.
        // Replace the content root explicitly instead of calling the test rule's
        // setContent(), which fails when the Activity has already set content.
        composeRule.activity.runOnUiThread {
            composeRule.activity.setContentView(
                ComposeView(composeRule.activity).apply {
                    setContent {
                        NativeStudyVideoLessonsScreen(
                            userId = "video-lessons-recording-test-user",
                            onBack = {},
                        )
                    }
                },
            )
        }
        composeRule.waitForIdle()

        composeRule.onNodeWithText("Classes de palavras para concursos").performClick()
        composeRule.onNodeWithText("Marcar aula como concluída").assertIsDisplayed()

        // WebView rendering runs outside Compose's idling clock. The recording
        // script waits for the WebViewClient onPageFinished log before tapping.
        Thread.sleep(70_000)
    }
}
