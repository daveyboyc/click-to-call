# Launch Checklist (v1.0.0)

## 1. Backend Deployment (`click-to-call-76c61`)
- [ ] Link billing account on `click-to-call-76c61`
- [ ] Enable `firestore.googleapis.com` and create Firestore database
- [ ] Deploy Firestore rules (`firebase/firestore.rules`)
- [ ] Deploy Cloud Function v2 `relay` (Node 20, `us-central1`)
- [ ] Smoke-test `GET https://us-central1-click-to-call-76c61.cloudfunctions.net/relay/health`

## 2. Privacy Policy (`gh-pages`)
- [ ] Copy `release-pack/privacy.html` to `gh-pages` root as `privacy.html`
- [ ] Confirm `https://daveyboyc.github.io/click-to-call/privacy.html` renders cleanly in browser

## 3. Chrome Extension Build & Chrome Web Store
- [ ] Run `cd extension && npm ci && npm test && npm run build`
- [ ] Zip `extension/dist/` as `click-to-call-extension-v1.0.0.zip`
- [ ] Capture screenshots: extension popup (QR pairing + paired state) and webpage detected numbers + toast
- [ ] Upload zip + copy from `release-pack/CHROME_WEB_STORE_LISTING.md` to Chrome Web Store Developer Dashboard
- [ ] Provide privacy policy URL (`https://daveyboyc.github.io/click-to-call/privacy.html`) and submit for review

## 4. Android App Build & Google Play Console
- [ ] Place real `google-services.json` (for `com.clicktocall` from `click-to-call-76c61`) at `android/app/google-services.json` (gitignored)
- [ ] Configure release upload keystore in `android/keystore.properties` (or env vars `CLICK_TO_CALL_KEYSTORE_*`)
- [ ] Run `cd android && ./gradlew testDebugUnitTest bundleRelease`
- [ ] Verify end-to-end on physical Android device using `e2e/test-page.html` (QR pair, `+44`/`020`/`+34`/`+353`/`+1`, foreground/background/locked, Unpair & Delete Data)
- [ ] Capture phone screenshots (home/pairing screen, QR scan, notification, native dialer with `tel:+...`)
- [ ] Upload `android/app/build/outputs/bundle/release/app-release.aab` to Play Console (Internal testing → Closed testing → Production)
- [ ] Complete Play Store listing (`GOOGLE_PLAY_LISTING.md`), Data Safety (`PLAY_STORE_DATA_SAFETY.md`), Content Rating, and Target Audience
- [ ] Tag `v1.0.0` GitHub Release
