package br.com.editalradar.app

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class PendingOAuthErrorTest {
    @Test
    fun keepsColdStartErrorPendingUntilTrustedAppIsReady() {
        val pending = PendingOAuthError()
        pending.enqueue("Falha no login")

        assertNull(pending.peekIfReady(isAppReady = false))
        assertEquals("Falha no login", pending.peekIfReady(isAppReady = true))
    }

    @Test
    fun clearsOnlyTheMessageWhoseDeliveryWasConfirmed() {
        val pending = PendingOAuthError()
        pending.enqueue("Primeiro erro")
        pending.markDelivered("mensagem diferente")

        assertEquals("Primeiro erro", pending.peekIfReady(isAppReady = true))

        pending.markDelivered("Primeiro erro")
        assertNull(pending.peekIfReady(isAppReady = true))
    }

    @Test
    fun keepsTheNewestCallbackError() {
        val pending = PendingOAuthError()
        pending.enqueue("Erro anterior")
        pending.enqueue("Erro mais recente")

        assertEquals("Erro mais recente", pending.peekIfReady(isAppReady = true))
    }
}
