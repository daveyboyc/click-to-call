# Play Store Submission Checklist

## Code & Compliance Ready
- [x] Package name: `com.clicktocall`
- [x] `compileSdk = 35`, `targetSdk = 35`, `minSdk = 26`
- [x] White adaptive launcher icons (`ic_launcher`, `ic_launcher_round`) + 128x128 & 512x512 store icons
- [x] True QR pairing flow (Android scans extension QR → `/pair/complete`)
- [x] Automatic FCM token rotation sync (`CallFirebaseService.onNewToken` → `/device/token`)
- [x] In-app **Unpair & Delete Data** action (`DELETE /device`) for Play Data Deletion compliance
- [x] Release signing hook configured (`android/keystore.properties` or `CLICK_TO_CALL_KEYSTORE_*` env vars)
- [x] Privacy policy HTML ready (`release-pack/privacy.html` → publish to `https://daveyboyc.github.io/click-to-call/privacy.html`)
- [x] Data Safety answers documented (`release-pack/PLAY_STORE_DATA_SAFETY.md`)
- [x] Listing copy drafted (`release-pack/GOOGLE_PLAY_LISTING.md`)

## Before Uploading to Play Console
- [ ] Place `google-services.json` in `android/app/google-services.json` (gitignored)
- [ ] Generate/configure upload keystore (`android/keystore.properties`)
- [ ] Build signed AAB: `cd android && ./gradlew bundleRelease`
- [ ] Run real-device QA gate (`docs/PAIRING_GUIDE.md`)
- [ ] Capture 4–8 phone screenshots (app home/paired state, QR scanner, incoming notification, native dialer showing `+44...`)

## Play Console Steps
1. Open https://play.google.com/console → Create app **"Click to Call"** (`com.clicktocall`)
2. Store listing: copy title/descriptions from `release-pack/GOOGLE_PLAY_LISTING.md`, category **Productivity**, upload 512x512 icon & phone screenshots
3. App content:
   - Privacy policy: `https://daveyboyc.github.io/click-to-call/privacy.html`
   - Data Safety: copy answers from `release-pack/PLAY_STORE_DATA_SAFETY.md`
   - Content rating: Everyone (no UGC, no ads)
   - Target audience: Adults, Teens
4. Release: upload `android/app/build/outputs/bundle/release/app-release.aab` to **Internal testing** → **Closed testing** → **Production**
