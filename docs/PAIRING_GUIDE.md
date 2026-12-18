# Pairing Guide (QR Flow)

This guide covers the QR-based pairing flow between the Chrome extension and the Android app.

## Architecture

```text
1. Extension popup: click "Pair Android Phone"
   → POST /pair/start → creates 5-min pairing session { sessionId, secret }
   → Renders QR code: { "v": 1, "url": "<relayUrl>", "sessionId": "...", "secret": "..." }
   → Polls GET /pair/status?sessionId=... (header X-Pair-Secret)

2. Android app: tap "Scan QR Code from Browser"
   → Scans QR code → fetches device FCM token
   → POST /pair/complete { sessionId, secret, fcmToken, deviceName }
   → Backend creates devices/{pairingId} in Firestore with hashed apiKey & deviceSecret
   → Android saves { relayUrl, pairingId, deviceSecret } locally

3. Extension poll completes
   → Claims { pairingId, apiKey, deviceName } once (session deleted from Firestore)
   → Saves credentials locally in chrome.storage.local

4. Clicking a phone number in Chrome
   → Normalizes to E.164 (preserving leading `+`)
   → POST /relay with Authorization: Bearer <apiKey> and { pairingId, number: "+442079460958" }
   → Backend validates Bearer key + E.164 + rate limit → pushes high-priority data-only FCM
   → Android recovers/validates `+` → shows notification → tap opens Intent.ACTION_DIAL (tel:+...)

5. Token rotation & Unpairing
   → When Android rotates its FCM token, CallFirebaseService.onNewToken calls POST /device/token
   → Tapping "Unpair & Delete Data" on Android (or "Unpair" in Chrome) calls DELETE /device
```

## Manual QA Verification Gate

Before submitting to Chrome Web Store or Google Play, verify all of the following on a physical Android device:

1. Generate QR in Chrome extension popup and scan with Android app → both show **Paired**.
2. Open `e2e/test-page.html` in Chrome and test:
   - `+44 20 7946 0958` → Android dialer opens `tel:+442079460958`
   - `020 7946 0958` (with default country `GB`) → Android dialer opens `tel:+442079460958`
   - `+34 612 345 678` → Android dialer opens `tel:+34612345678`
   - `+353 1 234 5678` → Android dialer opens `tel:+35312345678`
   - `+1 (415) 555-2671` → Android dialer opens `tel:+14155552671`
3. Test delivery with Android app in **foreground**, **background**, and **locked screen**.
4. Toggle **Enable click-to-call on pages** off in Chrome popup → page numbers revert to plain text; toggle back on → highlights return.
5. Tap **Unpair & Delete Data** on Android → subsequent clicks from Chrome return an unpaired error toast until re-paired.
