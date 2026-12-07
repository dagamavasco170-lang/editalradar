package br.com.editalradar.app

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PendingOAuthErrorTest {
    @Test
    fun keepsColdStartErrorPendingUntilTrustedAppIsReady() {
        val pending = PendingOAuthError()
        pending.enqueue()

        assertFalse(pending.isReady(isAppReady = false))
        assertTrue(pending.isReady(isAppReady = true))
    }

    @Test
    fun clearsErrorOnlyAfterDeliveryIsConfirmed() {
        val pending = PendingOAuthError()
        pending.enqueue()

        assertTrue(pending.isReady(isAppReady = true))
        pending.markDelivered()
        assertFalse(pending.isReady(isAppReady = true))
    }

    @Test
    fun repeatedCallbackErrorsRemainPendingUntilDelivered() {
        val pending = PendingOAuthError()
        pending.enqueue()
        pending.enqueue()

        assertTrue(pending.isReady(isAppReady = true))
        pending.markDelivered()
        assertFalse(pending.isReady(isAppReady = true))
    }
}
