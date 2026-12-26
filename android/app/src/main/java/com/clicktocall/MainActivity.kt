package com.clicktocall

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.view.View
import android.widget.Button
import android.widget.TextView
import android.widget.Toast
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import androidx.core.content.ContextCompat
import com.google.firebase.messaging.FirebaseMessaging
import com.journeyapps.barcodescanner.ScanContract
import com.journeyapps.barcodescanner.ScanIntentResult
import com.journeyapps.barcodescanner.ScanOptions
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {
    private lateinit var statusText: TextView
    private lateinit var pairingStatusText: TextView
    private lateinit var requestPermissionButton: Button
    private lateinit var scanQrButton: Button
    private lateinit var unpairButton: Button
    private lateinit var pairingStore: PairingStore

    private val ioExecutor = Executors.newSingleThreadExecutor()

    private val notificationPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        updateNotificationPermissionStatus(granted)
    }

    private val cameraPermissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestPermission()
    ) { granted ->
        if (granted) {
            launchQrScanner()
        } else {
            Toast.makeText(this, getString(R.string.camera_permission_required), Toast.LENGTH_SHORT).show()
        }
    }

    private val qrScanLauncher = registerForActivityResult(ScanContract()) { result: ScanIntentResult ->
        if (result.contents != null) {
            handleQrScanResult(result.contents)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        pairingStore = PairingStore(this)
        statusText = findViewById(R.id.statusText)
        pairingStatusText = findViewById(R.id.pairingStatusText)
        requestPermissionButton = findViewById(R.id.requestPermissionButton)
        scanQrButton = findViewById(R.id.scanQrButton)
        unpairButton = findViewById(R.id.unpairButton)

        NotificationHelper(this).ensureNotificationChannel()
        updateNotificationPermissionStatus(hasNotificationPermission())
        refreshPairingUi()
        maybeHandleDialIntent(intent)
        syncTokenIfPaired()

        requestPermissionButton.setOnClickListener {
            requestNotificationPermissionIfNeeded(forceRequest = true)
        }

        scanQrButton.setOnClickListener {
            requestCameraPermissionAndScan()
        }

        unpairButton.setOnClickListener {
            unpairDevice()
        }

        requestNotificationPermissionIfNeeded(forceRequest = false)
    }

    override fun onDestroy() {
        ioExecutor.shutdown()
        super.onDestroy()
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        maybeHandleDialIntent(intent)
    }

    private fun maybeHandleDialIntent(intent: Intent) {
        val number = intent.getStringExtra(NotificationHelper.EXTRA_NUMBER) ?: return
        val recovered = DialerHelper.recoverIncomingNumber(number) ?: DialerHelper.sanitiseNumber(number) ?: return
        statusText.text = getString(R.string.status_opening_dialer, recovered)
        DialerHelper.launchDialer(this, recovered)
    }

    private fun refreshPairingUi() {
        val stored = pairingStore.load()
        if (stored != null) {
            pairingStatusText.text = getString(R.string.pairing_status_paired)
            scanQrButton.text = getString(R.string.repair_qr_code)
            unpairButton.visibility = View.VISIBLE
            unpairButton.isEnabled = true
        } else {
            pairingStatusText.text = getString(R.string.pairing_status_unpaired)
            scanQrButton.text = getString(R.string.scan_qr_code)
            unpairButton.visibility = View.GONE
        }
    }

    private fun syncTokenIfPaired() {
        val stored = pairingStore.load() ?: return
        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { token ->
                if (token.isNullOrBlank()) return@addOnSuccessListener
                ioExecutor.execute {
                    PairingClient.updateFcmToken(
                        relayUrl = stored.relayUrl,
                        pairingId = stored.pairingId,
                        deviceSecret = stored.deviceSecret,
                        fcmToken = token
                    )
                }
            }
    }

    private fun requestCameraPermissionAndScan() {
        if (ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.CAMERA
            ) == PackageManager.PERMISSION_GRANTED
        ) {
            launchQrScanner()
        } else {
            cameraPermissionLauncher.launch(Manifest.permission.CAMERA)
        }
    }

    private fun launchQrScanner() {
        val options = ScanOptions().apply {
            setDesiredBarcodeFormats(ScanOptions.QR_CODE)
            setPrompt(getString(R.string.qr_scanner_prompt))
            setCameraId(0)
            setBeepEnabled(false)
            setBarcodeImageEnabled(false)
            setOrientationLocked(false)
        }
        qrScanLauncher.launch(options)
    }

    private fun handleQrScanResult(contents: String) {
        val qrPayload = PairingClient.parseQrPayload(contents)
        if (qrPayload == null) {
            Toast.makeText(this, getString(R.string.qr_invalid_code), Toast.LENGTH_LONG).show()
            return
        }

        scanQrButton.isEnabled = false
        pairingStatusText.text = getString(R.string.pairing_status_connecting)

        FirebaseMessaging.getInstance().token
            .addOnSuccessListener { fcmToken ->
                if (fcmToken.isNullOrBlank()) {
                    scanQrButton.isEnabled = true
                    refreshPairingUi()
                    Toast.makeText(this, getString(R.string.fcm_token_unavailable), Toast.LENGTH_LONG).show()
                    return@addOnSuccessListener
                }

                val deviceName = buildDeviceDisplayName()
                ioExecutor.execute {
                    val result = PairingClient.completePairing(qrPayload, fcmToken, deviceName)
                    runOnUiThread {
                        scanQrButton.isEnabled = true
                        result.onSuccess { creds ->
                            pairingStore.save(
                                relayUrl = creds.relayUrl,
                                pairingId = creds.pairingId,
                                deviceSecret = creds.deviceSecret
                            )
                            refreshPairingUi()
                            Toast.makeText(this, getString(R.string.pairing_success), Toast.LENGTH_LONG).show()
                        }.onFailure { error ->
                            refreshPairingUi()
                            Toast.makeText(
                                this,
                                getString(R.string.pairing_failed, error.message ?: "unknown error"),
                                Toast.LENGTH_LONG
                            ).show()
                        }
                    }
                }
            }
            .addOnFailureListener {
                scanQrButton.isEnabled = true
                refreshPairingUi()
                Toast.makeText(this, getString(R.string.fcm_token_unavailable), Toast.LENGTH_LONG).show()
            }
    }

    private fun unpairDevice() {
        val stored = pairingStore.load()
        if (stored == null) {
            refreshPairingUi()
            return
        }

        unpairButton.isEnabled = false
        pairingStatusText.text = getString(R.string.pairing_status_unpairing)

        ioExecutor.execute {
            val result = PairingClient.unpairAndDeleteData(
                relayUrl = stored.relayUrl,
                pairingId = stored.pairingId,
                deviceSecret = stored.deviceSecret
            )
            pairingStore.clear()
            runOnUiThread {
                refreshPairingUi()
                val message = if (result.isSuccess) {
                    getString(R.string.unpair_success)
                } else {
                    getString(R.string.unpair_local_only)
                }
                Toast.makeText(this, message, Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun buildDeviceDisplayName(): String {
        val manufacturer = Build.MANUFACTURER?.trim().orEmpty()
        val model = Build.MODEL?.trim().orEmpty()
        return when {
            model.isEmpty() -> "Android Device"
            manufacturer.isNotEmpty() && model.startsWith(manufacturer, ignoreCase = true) -> model
            manufacturer.isNotEmpty() -> "$manufacturer $model"
            else -> model
        }
    }

    private fun requestNotificationPermissionIfNeeded(forceRequest: Boolean) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            updateNotificationPermissionStatus(true)
            return
        }

        if (hasNotificationPermission()) {
            updateNotificationPermissionStatus(true)
            return
        }

        updateNotificationPermissionStatus(false)
        if (forceRequest) {
            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
    }

    private fun hasNotificationPermission(): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                this,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    private fun updateNotificationPermissionStatus(granted: Boolean) {
        statusText.text = if (granted) {
            getString(R.string.status_ready)
        } else {
            getString(R.string.status_permission_required)
        }
        requestPermissionButton.visibility =
            if (!granted && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) View.VISIBLE else View.GONE
    }

    companion object {
        fun createLaunchIntent(context: Context, number: String): Intent {
            return Intent(context, MainActivity::class.java).apply {
                putExtra(NotificationHelper.EXTRA_NUMBER, number)
                flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP
            }
        }
    }
}
