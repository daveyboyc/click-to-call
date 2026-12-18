# Privacy Policy for Click to Call

Effective date: 2026-12-18

Click to Call consists of a Chrome browser extension and a companion Android app that let you click a phone number on a web page and open it in your Android phone's native dialer.

## 1. Data We Collect and Process

Click to Call processes only the minimum data required to pair your browser with your phone and deliver clicked phone numbers:

- **Device pairing identifiers & push token:** When you scan the pairing QR code in the Android app, the app sends your device's Firebase Cloud Messaging (FCM) registration token and basic device model name (for example, "Pixel 9") to the Click to Call relay backend. The backend stores this record in Cloud Firestore alongside hashed pairing credentials (`pairingId`, `apiKey` hash, and `deviceSecret` hash) so only your paired browser can send numbers to your phone and your phone can refresh its FCM token if it rotates.
- **Clicked phone numbers (in transit only):** When you click a detected phone number in the browser, the E.164 formatted number (e.g., `+442079460958`) is sent over HTTPS to the relay service and forwarded immediately to your phone via Firebase Cloud Messaging. Clicked phone numbers are **not** stored in our cloud database; recent send history is stored locally in your browser's extension storage only.
- **Short-lived QR pairing sessions:** Temporary pairing session records are created in Firestore when you generate a QR code and are deleted immediately once pairing completes or after 5 minutes.
- **Camera access (Android):** Used solely on-device to scan the pairing QR code displayed by your browser extension. Camera images are never recorded, stored, or transmitted.

## 2. How Data Is Used

Data is used strictly to:
- Pair your browser extension with your Android device via QR code
- Deliver clicked phone numbers to your paired Android device via FCM
- Automatically keep your push token up to date when Android rotates it
- Enforce rate limits and prevent abuse of the relay service

## 3. What Click to Call Does Not Do

Click to Call does **not**:
- Sell or share personal data with third parties for advertising or marketing
- Collect or transmit your browsing history or unrelated webpage content
- Access your Android contacts, call logs, or SMS messages
- Place phone calls automatically without your confirmation (it only opens Android's native dialer with the number pre-filled)

## 4. Infrastructure & Service Providers

Click to Call uses Google Cloud / Firebase infrastructure (Cloud Functions / Cloud Run, Cloud Firestore, and Firebase Cloud Messaging) solely to route pairing handshakes and push notifications over encrypted HTTPS/TLS connections.

## 5. Data Retention & Deletion

- **In-app deletion:** You can permanently delete your pairing record and stored FCM token from our cloud database at any time by tapping **"Unpair & Delete Data"** in the Android app or clicking **"Unpair"** in the Chrome extension popup.
- **Local data:** Extension history and settings live only in local Chrome storage and are deleted if you remove the extension.
- **Operational logs:** Standard cloud infrastructure error/request logs may be retained temporarily for reliability and abuse prevention.

## 6. Contact

For privacy questions or data deletion requests, contact: **davidcrawford83@gmail.com**
