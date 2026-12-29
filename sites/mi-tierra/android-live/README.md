# HOC Driver for Android (live app)

Making a new version? Read `DEVELOPING.md` first.

App ID `shop.heartofcolumbus.driver`. It shows one page, `https://mitierra.heartofcolumbus.shop/driver.html`, and lends it the phone's GPS and an encrypted place to remember the sign-in. It is separate from the private training shell in `../android/` (`shop.heartofcolumbus.driver.training`); the two install side by side and never replace each other.

## What it can and cannot do

- Sign-in happens on the page. The app never stores the password or order data, keeps cookies and web storage off, and is excluded from backup.
- Remember me (Android 11 and later, with a screen lock): the app keeps the current sign-in token encrypted with a phone keystore key that cannot be exported. It gives the token to the page only after Android confirms a face, fingerprint or the screen lock. The check is made by the app, not tied to the key itself, so that face unlock works on phones where Android rates it below fingerprint. Signing out, or a rejected sign-in, deletes the token and the key.
- Only the exact page address can load as a page. Requests are limited to the site and the delivery database, over HTTPS.
- GPS uses a message channel limited to that origin, main frame and exact address. No JavaScript interface object is exposed. A run the driver starts keeps going behind other apps and with the phone locked, with a notification showing, until they stop it, sign out or close the app. Positions stay in memory. Only the mileage total the driver reviews is saved.
- Optional floating button over other apps while a run is tracking. It is off until the driver allows it, and only leads back to the app.
- Google Maps directions open in Maps. Phone links open the dialer. Nothing else can leave the app.
- Permissions: Internet, precise and approximate location, a location service for a run in progress, notifications, face and fingerprint unlock, and display over other apps for the floating button. No all the time location, storage or install permission.

## Build and check

    gradle :app:assembleRelease :app:lintRelease
    ./verify.sh app/build/outputs/apk/release/app-release-unsigned.apk unsigned

Pass the private download page with `-PhocUpdateDriveUrl=` when building the file to sign. Never commit that address, a key or a password. Release output is unsigned on purpose.

## Release

1. Sign once on the trusted computer with the single durable release key. Never create a second key for this app ID.
2. Run `./verify.sh <file> signed <signer SHA-256>`, or compare the signer digest and file hash by hand.
3. Install on the phone and complete the checks below.
4. Install it over the previous version, signed with the same key.
5. Only then fill in `../driver-app-release.json` and set `enabled` to true, as `DEVELOPING.md` describes. The app ignores any notice with a different app ID or signer.

## Phone checks

Version 1.0.0 was signed, installed and reported working by the driver on 2026-12-28. Version 1.1.0 was installed over it as an update and reported working the same day. Repeat this list for each release:

- Install, open, sign in with the approved driver account, sign out.
- Airplane mode at launch and in the middle of an order, then reconnect.
- Go online, turn on the order sound, and hear it with the screen on.
- Accept, navigate in Maps, come back still signed in, collect and deliver a real order.
- Allow, deny and approximate-only location; Location switched off; a short drive with review and save against the odometer.
- The same drive with Maps on screen, and again with the phone locked. The notification shows the whole time and goes away after Stop and review.
- Online with a run tracking and Maps on screen for ten minutes: still online, and a new order makes its sound.
- Floating button: allow it, drag it, tap it to return, turn it off again.
- Back button, screen rotation, large text, and the keyboard on the hours and expense sheets.
- Remember me: sign in, close the app from recent apps, reopen and unlock with face, fingerprint and PIN. Cancel once and use the password. Restart the phone and unlock. Sign out and confirm it asks for the password.
- Update from the previous version without uninstalling.
