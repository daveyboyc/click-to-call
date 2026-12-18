# Chrome Web Store Listing Draft

## Name
Click to Call

## Summary
Send phone numbers from Chrome to your Android phone and open them in the dialer instantly.

## Description
Click to Call detects phone numbers on web pages and lets you send them to your paired Android phone with one click.

Ideal for CRM workflows, directory websites, property sites, spreadsheets, and any page containing phone numbers.

### Features
- Automatically detects phone numbers on web pages and normalizes them to international E.164 format (`+...`)
- One-click send to your paired Android phone with non-blocking toast feedback
- Fast QR-code pairing directly between your browser and Android app
- Configurable default country for local-format numbers
- Instant on/off toggle that cleanly restores page text when disabled
- Recent send history stored locally in Chrome
- One-click unpair to remove your cloud pairing record anytime

### How it works
1. Install the Click to Call Android app and Chrome extension
2. Open the extension popup and click **Pair Android Phone**
3. Scan the QR code with the Android app
4. Click any detected phone number on a web page
5. Tap the notification on your Android phone to open the native dialer with the number ready to call

### Privacy
Click to Call sends only the phone number you click and your paired session credentials to the Click to Call relay service over HTTPS so the request can reach your Android phone. It does not collect browsing history or sell personal data.

## Category
Productivity

## Language
English (UK)

## Single Purpose Justification
Detect phone numbers on web pages and send a clicked number to the user's paired Android phone for dialing.

## Permission Justifications
- **`storage`**: Stores local pairing credentials, default country preference, enabled state, and recent send history locally in Chrome.
- **Content script on web pages**: Scans visible page text nodes (skipping inputs, scripts, code blocks, and existing links) to make phone numbers clickable.
- **Host permission (`us-central1-click-to-call-76c61.cloudfunctions.net`, `relay-wzd65p5l6a-uc.a.run.app`)**: Sends QR pairing requests and clicked phone numbers exclusively to the Click to Call relay service.

## Privacy Policy URL
https://daveyboyc.github.io/click-to-call/privacy.html
