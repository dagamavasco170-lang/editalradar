package br.com.editalradar.app

/**
 * Holds OAuth callback errors until the trusted React app shell is mounted.
 * The message is cleared only after evaluateJavascript confirms delivery.
 */
internal class PendingOAuthError {
    private var pendingMessage: String? = null

    fun enqueue(message: String) {
        pendingMessage = message
    }

    fun peekIfReady(isAppReady: Boolean): String? =
        if (isAppReady) pendingMessage else null

    fun markDelivered(message: String) {
        if (pendingMessage == message) pendingMessage = null
    }
}
