package br.com.editalradar.app

import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertFalse
import org.junit.Test
import org.junit.runner.RunWith

@RunWith(AndroidJUnit4::class)
class MainActivityWebViewSecurityTest {
    @Test
    fun mainWebViewDisablesContentAccessAtConstruction() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val webViewField = MainActivity::class.java.getDeclaredField("webView")
                webViewField.isAccessible = true
                val webView = webViewField.get(activity) as WebView

                assertFalse(webView.settings.allowContentAccess)
            }
        }
    }

    @Test
    fun secureWebViewFactoryDisablesContentAndFileAccessBeforeUse() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            scenario.onActivity { activity ->
                val webView = SecureWebViewFactory.create(activity)
                try {
                    assertFalse(webView.settings.allowContentAccess)
                    assertFalse(webView.settings.allowFileAccess)
                    assertFalse(webView.settings.allowFileAccessFromFileURLs)
                    assertFalse(webView.settings.allowUniversalAccessFromFileURLs)
                } finally {
                    webView.destroy()
                }
            }
        }
    }
}
