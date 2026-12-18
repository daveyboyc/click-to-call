package com.clicktocall

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
class PairingClientTest {
    @Test
    fun parseQrPayload_parsesValidV1PayloadAndTrimsTrailingSlash() {
        val raw = """
            {"v":1,"url":"https://us-central1-click-to-call-76c61.cloudfunctions.net/relay/","sessionId":"0123456789abcdef0123456789abcdef","secret":"test-secret-123"}
        """.trimIndent()

        val payload = PairingClient.parseQrPayload(raw)
        assertNotNull(payload)
        assertEquals("https://us-central1-click-to-call-76c61.cloudfunctions.net/relay", payload!!.relayUrl)
        assertEquals("0123456789abcdef0123456789abcdef", payload.sessionId)
        assertEquals("test-secret-123", payload.secret)
    }

    @Test
    fun parseQrPayload_rejectsInsecureHttpRelayUrls() {
        val raw = """
            {"v":1,"url":"http://evil.example.com/relay","sessionId":"0123456789abcdef0123456789abcdef","secret":"abc"}
        """.trimIndent()

        assertNull(PairingClient.parseQrPayload(raw))
    }

    @Test
    fun isAllowedRelayUrl_allowsHttpsAndLocalEmulatorOnly() {
        assertTrue(PairingClient.isAllowedRelayUrl("https://us-central1-click-to-call-76c61.cloudfunctions.net/relay"))
        assertTrue(PairingClient.isAllowedRelayUrl("http://10.0.2.2:5001/relay"))
        assertTrue(PairingClient.isAllowedRelayUrl("http://localhost:5001/relay"))
        assertFalse(PairingClient.isAllowedRelayUrl("http://example.com/relay"))
        assertFalse(PairingClient.isAllowedRelayUrl("javascript:alert(1)"))
    }

    @Test
    fun parseQrPayload_rejectsMissingFieldsAndNonJson() {
        assertNull(PairingClient.parseQrPayload("not-json"))
        assertNull(PairingClient.parseQrPayload("""{"url":"https://example.com","sessionId":"abc"}"""))
    }
}
