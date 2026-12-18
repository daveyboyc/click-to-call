package com.clicktocall

import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URI
import java.net.URL

data class QrPayload(
    val relayUrl: String,
    val sessionId: String,
    val secret: String
)

data class PairingCredentials(
    val relayUrl: String,
    val pairingId: String,
    val deviceSecret: String
)

object PairingClient {
    private const val CONNECT_TIMEOUT_MS = 10_000
    private const val READ_TIMEOUT_MS = 15_000

    fun isAllowedRelayUrl(rawUrl: String): Boolean {
        val trimmed = rawUrl.trim()
        val uri = try {
            URI(trimmed)
        } catch (_: Exception) {
            return false
        }
        val scheme = uri.scheme?.lowercase() ?: return false
        val host = uri.host?.lowercase() ?: return false
        if (scheme == "https") {
            return host.isNotEmpty()
        }
        if (scheme == "http") {
            return host == "localhost" || host == "127.0.0.1" || host == "10.0.2.2"
        }
        return false
    }

    fun parseQrPayload(rawContents: String): QrPayload? {
        if (rawContents.isBlank()) {
            return null
        }
        return try {
            val json = JSONObject(rawContents)
            val url = json.optString("url", "").trim().trimEnd('/')
            val sessionId = json.optString("sessionId", "").trim()
            val secret = json.optString("secret", "").trim()
            if (!isAllowedRelayUrl(url) || sessionId.isEmpty() || secret.isEmpty()) {
                null
            } else {
                QrPayload(relayUrl = url, sessionId = sessionId, secret = secret)
            }
        } catch (_: Exception) {
            null
        }
    }

    fun completePairing(qr: QrPayload, fcmToken: String, deviceName: String): Result<PairingCredentials> {
        val payload = JSONObject().apply {
            put("sessionId", qr.sessionId)
            put("secret", qr.secret)
            put("fcmToken", fcmToken)
            put("deviceName", deviceName)
        }

        return requestJson(
            method = "POST",
            endpoint = "${qr.relayUrl}/pair/complete",
            body = payload
        ).mapCatching { json ->
            val pairingId = json.optString("pairingId", "").trim()
            val deviceSecret = json.optString("deviceSecret", "").trim()
            if (pairingId.isEmpty() || deviceSecret.isEmpty()) {
                throw IllegalStateException("Relay returned incomplete pairing credentials")
            }
            PairingCredentials(
                relayUrl = qr.relayUrl,
                pairingId = pairingId,
                deviceSecret = deviceSecret
            )
        }
    }

    fun updateFcmToken(
        relayUrl: String,
        pairingId: String,
        deviceSecret: String,
        fcmToken: String
    ): Result<Unit> {
        val payload = JSONObject().apply {
            put("pairingId", pairingId)
            put("fcmToken", fcmToken)
        }

        return requestJson(
            method = "POST",
            endpoint = "${relayUrl.trimEnd('/')}/device/token",
            bearerToken = deviceSecret,
            body = payload
        ).map { Unit }
    }

    fun unpairAndDeleteData(
        relayUrl: String,
        pairingId: String,
        deviceSecret: String
    ): Result<Unit> {
        val payload = JSONObject().apply {
            put("pairingId", pairingId)
        }

        return requestJson(
            method = "DELETE",
            endpoint = "${relayUrl.trimEnd('/')}/device",
            bearerToken = deviceSecret,
            body = payload
        ).map { Unit }
    }

    private fun requestJson(
        method: String,
        endpoint: String,
        bearerToken: String? = null,
        body: JSONObject? = null
    ): Result<JSONObject> {
        var connection: HttpURLConnection? = null
        return try {
            connection = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = method
                connectTimeout = CONNECT_TIMEOUT_MS
                readTimeout = READ_TIMEOUT_MS
                setRequestProperty("Content-Type", "application/json; charset=utf-8")
                setRequestProperty("Accept", "application/json")
                if (!bearerToken.isNullOrBlank()) {
                    setRequestProperty("Authorization", "Bearer $bearerToken")
                }
                if (body != null) {
                    doOutput = true
                }
            }

            if (body != null) {
                OutputStreamWriter(connection.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(body.toString())
                }
            }

            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val raw = stream?.use { input ->
                BufferedReader(InputStreamReader(input, Charsets.UTF_8)).readText()
            }.orEmpty()

            val parsed = if (raw.isNotBlank()) {
                try {
                    JSONObject(raw)
                } catch (_: Exception) {
                    JSONObject().put("error", raw)
                }
            } else {
                JSONObject()
            }

            if (status in 200..299) {
                Result.success(parsed)
            } else {
                val message = parsed.optString("error").ifBlank { "HTTP $status" }
                Result.failure(IllegalStateException(message))
            }
        } catch (error: Exception) {
            Result.failure(error)
        } finally {
            connection?.disconnect()
        }
    }
}
