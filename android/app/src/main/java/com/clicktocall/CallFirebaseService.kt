package com.clicktocall

import android.util.Log
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage
import java.util.concurrent.Executors

class CallFirebaseService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        super.onNewToken(token)
        Log.d("CallFirebaseService", "FCM token refreshed")

        val stored = PairingStore(applicationContext).load() ?: return
        syncExecutor.execute {
            val result = PairingClient.updateFcmToken(
                relayUrl = stored.relayUrl,
                pairingId = stored.pairingId,
                deviceSecret = stored.deviceSecret,
                fcmToken = token
            )
            if (result.isFailure) {
                Log.w("CallFirebaseService", "Failed to sync refreshed FCM token", result.exceptionOrNull())
            }
        }
    }

    override fun onMessageReceived(message: RemoteMessage) {
        super.onMessageReceived(message)

        val rawNumber = message.data["number"]
        if (rawNumber.isNullOrBlank()) {
            Log.w("CallFirebaseService", "Ignoring FCM data message without number")
            return
        }

        val number = DialerHelper.recoverIncomingNumber(rawNumber)
        if (number == null) {
            Log.w("CallFirebaseService", "Ignoring FCM data message with invalid number: $rawNumber")
            return
        }

        NotificationHelper(applicationContext).showIncomingCallNotification(number)
    }

    companion object {
        private val syncExecutor = Executors.newSingleThreadExecutor()
    }
}
