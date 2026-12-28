# HOC Driver: Android training APK

This first Android build bundles the real HOC driver UI and an in-memory training adapter. It works offline: the manifest lacks INTERNET permission, the WebView serves only bundled assets from its local HTTPS origin, external navigation is blocked, and the launch URL is pinned to training mode. It does not contain database or payment credentials. All merchant offers and accounting entries are fictional. Foreground location permission is optional for testing reviewed GPS mileage; nothing is transmitted. A new launch clears the simulation.

## Windows / Android Studio

1. Install Android Studio and SDK Platform 35 / Build Tools 35.0.0. Use JDK 17 (Android Studio's bundled compatible JDK).
2. Open this `sites/mi-tierra/android` directory inside a full repository checkout.
3. Sync with Gradle 8.10.2. If Android Studio asks for a Gradle installation, use that version. The repo does not include an unverified wrapper JAR. From a terminal with Gradle 8.10.2: `gradle :app:assembleDebug`.
4. The debug APK is `app/build/outputs/apk/debug/app-debug.apk`. Install on an Android Studio emulator or a physical test phone via `adb install -r app/build/outputs/apk/debug/app-debug.apk`; alternatively transfer the APK and install it using your phone's package installer.
5. Open HOC Driver (the in-app TRAINING ONLY warning stays), go online, add two offers from different merchants, accept both, collect, batch, confirm handoffs, inspect earnings, test a failed handoff and return, log odometer and expenses. Use emulator location controls to test foreground GPS and permission denial. Test with airplane mode as well.
6. CSV exports work in the browser; native file-saving/sharing is not yet implemented. No navigation or phone calls are allowed in this offline build.

GitHub Actions builds the training APK as a temporary artifact on the network PR. Use the artifact only for test devices. A signed live Android build requires a separate package/application policy, verified isolated backend, secure hosted origin, explicit connection configuration, native notifications and background-GPS permission/foreground service design, plus production acceptance. None of that is enabled by this demo.

Do not upload customer data or production credentials to the Android project or CI.

## Private update-enabled training release

The debug build remains offline. The release variant can check a fixed HTTPS metadata endpoint on launch. No order, GPS, earnings, login or device identifiers are included in the GET. The response must describe a newer training package with the installed certificate fingerprint. If offline or malformed, the checker does nothing. The prompt opens the one restricted Drive file in the user's browser; Android handles installation and user confirmation. The APK checksum in metadata is for operator release verification, not an in-app download verifier. No automatic installation or background location permission is added.

Trusted operator release procedure:

1. Keep a single restricted Drive file for the APK, accessible only to approved testers. Obtain its exact https://drive.google.com/file/d/FILE_ID/view link privately.
2. Generate and securely back up a durable dedicated training signing key on a trusted machine (for example, interactive keytool). Never commit or paste the key/passwords, place them in PR CI, or use a temporary cloud debug key for distributed releases. The previous debug APK may require one uninstall/reinstall because of the different signer; training session state is temporary.
3. Increment versionCode on every release. Run Gradle 8.10.2 with `gradle :app:assembleRelease -PhocUpdateDriveUrl=PRIVATE_DRIVE_FILE_VIEW_URL` on the approved Linux build host. The resulting release APK is unsigned. Use SDK Build Tools 35.0.0 zipalign and apksigner on the trusted signing host; supply passwords interactively or via approved secure mechanism. Verify with apksigner verify --verbose --print-certs, aapt dump badging, aapt dump permissions, and sha256sum.
4. Install and test the signed APK on one phone, including GPS precise/denied permission, airplane mode, and training deliveries. Verify it has INTERNET and foreground location permissions but not REQUEST_INSTALL_PACKAGES or ACCESS_BACKGROUND_LOCATION.
5. Replace the binary version of the same private Drive file, keeping its ID and ACL, and verify the downloaded file's SHA-256 and signing certificate. Do not publish an APK or Drive credentials to GitHub.
6. Only then publish sites/mi-tierra/driver-release.json with schema 1, enabled true, version_code (integer), version_name (string), app_id (shop.heartofcolumbus.driver.training), signer_sha256 (lowercase 64 hex certificate digest), apk_sha256 (lowercase 64 hex APK digest). The initial manifest is disabled. Publish the metadata via normal verified deployment; no Drive ID is included in it. Check that the previous signed release prompts once on launch and installs in place.
7. To pause the channel, publish enabled false. Never roll back versionCode or change the signing key casually.

This is not a live delivery application; training remains local. No private Drive link is required for ordinary CI builds. The unsigned release is compile/permission evidence only and must not be distributed.

### Native GPS verification

The Android training shell now uses Android LocationManager's GPS provider via a restricted WebView message listener. It does not use WebView browser geolocation. Precise foreground permission is requested only when Start GPS is tapped. When the Activity pauses, the listener is removed and mileage accrual pauses; resuming starts a fresh acquisition. No background location, network location provider, or upload of coordinates is used. Browser/PWA keeps standard geolocation. Test both variants on a physical phone: permission not yet granted, approximate-only denial, precise permission granted, Location disabled, outdoor satellite fix, pause/resume with no bridged mileage, Stop GPS, and airplane mode. Also verify the UI clearly reports no fix and manual odometer remains usable. Older WebViews without the scoped message listener show manual-entry guidance rather than exposing an unrestricted bridge.
