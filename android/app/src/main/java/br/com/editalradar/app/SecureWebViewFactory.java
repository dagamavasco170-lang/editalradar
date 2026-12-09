package br.com.editalradar.app;

import android.content.Context;
import android.webkit.WebView;

/**
 * Creates WebViews with access to content providers disabled before they are configured
 * or attached to a view hierarchy.
 */
public final class SecureWebViewFactory {
    private SecureWebViewFactory() {
    }

    public static WebView create(Context context) {
        WebView webView = new WebView(context);
        webView.getSettings().setAllowContentAccess(false);
        webView.getSettings().setAllowFileAccess(false);
        webView.getSettings().setAllowFileAccessFromFileURLs(false);
        webView.getSettings().setAllowUniversalAccessFromFileURLs(false);
        return webView;
    }
}
