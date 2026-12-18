package com.clicktocall

import android.content.Context

data class StoredPairing(
    val relayUrl: String,
    val pairingId: String,
    val deviceSecret: String,
    val pairedAtMillis: Long
)

class PairingStore(context: Context) {
    private val prefs = context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun load(): StoredPairing? {
        val pairingId = prefs.getString(KEY_PAIRING_ID, null)?.trim().orEmpty()
        val deviceSecret = prefs.getString(KEY_DEVICE_SECRET, null)?.trim().orEmpty()
        if (pairingId.isEmpty() || deviceSecret.isEmpty()) {
            return null
        }
        val relayUrl = prefs.getString(KEY_RELAY_URL, DEFAULT_RELAY_URL)?.trim()
            .takeUnless { it.isNullOrEmpty() } ?: DEFAULT_RELAY_URL
        val pairedAt = prefs.getLong(KEY_PAIRED_AT, 0L)
        return StoredPairing(
            relayUrl = relayUrl.trimEnd('/'),
            pairingId = pairingId,
            deviceSecret = deviceSecret,
            pairedAtMillis = pairedAt
        )
    }

    fun isPaired(): Boolean = load() != null

    fun save(relayUrl: String, pairingId: String, deviceSecret: String, nowMillis: Long = System.currentTimeMillis()) {
        prefs.edit()
            .putString(KEY_RELAY_URL, relayUrl.trim().trimEnd('/'))
            .putString(KEY_PAIRING_ID, pairingId.trim())
            .putString(KEY_DEVICE_SECRET, deviceSecret.trim())
            .putLong(KEY_PAIRED_AT, nowMillis)
            .apply()
    }

    fun clear() {
        prefs.edit()
            .remove(KEY_RELAY_URL)
            .remove(KEY_PAIRING_ID)
            .remove(KEY_DEVICE_SECRET)
            .remove(KEY_PAIRED_AT)
            .apply()
    }

    companion object {
        const val DEFAULT_RELAY_URL = "https://us-central1-click-to-call-76c61.cloudfunctions.net/relay"
        private const val PREFS_NAME = "clicktocall_pairing"
        private const val KEY_RELAY_URL = "relay_url"
        private const val KEY_PAIRING_ID = "pairing_id"
        private const val KEY_DEVICE_SECRET = "device_secret"
        private const val KEY_PAIRED_AT = "paired_at"
    }
}
