# Google Play Store — Data Safety Form Answers

## Data Collection

**Does your app collect or share any of the required user data types?**  
Yes — Device or other IDs

**Is all of the user data collected by your app encrypted in transit?**  
Yes (HTTPS/TLS for all relay requests and Firebase Cloud Messaging)

**Do you provide a way for users to request that their data is deleted?**  
Yes — In-app **"Unpair & Delete Data"** button permanently deletes the device pairing record and FCM token from Cloud Firestore immediately (`DELETE /device`). Users can also email `davidcrawford83@gmail.com`.

---

## Data Types

### Device or other IDs
- **Collected:** Yes (Firebase Cloud Messaging registration token and random pairing ID)
- **Shared with third parties:** No
- **Processed ephemerally:** No (stored in Cloud Firestore while paired so the browser can route numbers and handle token rotation)
- **Required vs Optional:** Required for app functionality
- **Purpose:** App functionality (routing clicked phone numbers from the user's paired browser extension to their Android device)

### Phone numbers
- **Collected:** No (clicked phone numbers are transmitted transiently via FCM to open Android's native dialer and are not persisted on our servers)

### Camera / Photos
- **Collected:** No (camera permission is used solely on-device for QR code scanning; no images are saved or transmitted)

---

## Security Practices

- HTTPS/TLS encryption for all data in transit
- Bearer API key authentication (`SHA-256` hashed in Firestore) required to relay numbers
- Strict backend-only Firestore security rules (`allow read, write: if false;` for direct client access)
- In-app **Unpair & Delete Data** action deletes the cloud pairing record immediately

---

## Play Store Metadata

- **App category:** Productivity
- **Content rating:** Everyone
- **Target audience:** Adults, Teens
- **Privacy Policy URL:** `https://daveyboyc.github.io/click-to-call/privacy.html`
- **Target SDK:** API 35 (Android 15)
