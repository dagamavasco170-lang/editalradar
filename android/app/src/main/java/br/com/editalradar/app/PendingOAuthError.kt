package br.com.editalradar.app

/**
 * Holds a generic OAuth callback error until the trusted React app shell is mounted.
 * No callback-provided text is forwarded into JavaScript.
 */
internal class PendingOAuthError {
    private var pending = false

    fun enqueue() {
        pending = true
    }

    fun isReady(isAppReady: Boolean): Boolean = isAppReady && pending

    fun markDelivered() {
        pending = false
    }
}
