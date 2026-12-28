# HOC Driver Training — Android APK

This first Android build bundles the real HOC driver UI and an in-memory training adapter. It works offline: the manifest lacks INTERNET permission, the WebView serves only bundled assets from its local HTTPS origin, external navigation is blocked, and the launch URL is pinned to training mode. It does not contain database or payment credentials. All merchant offers and accounting entries are fictional. Foreground location permission is optional for testing reviewed GPS mileage; nothing is transmitted. A new launch clears the simulation.

## Windows / Android Studio

1. Install Android Studio and SDK Platform 35 / Build Tools 35.0.0. Use JDK 17 (Android Studio's bundled compatible JDK).
2. Open this `sites/mi-tierra/android` directory inside a full repository checkout.
3. Sync with Gradle 8.10.2. If Android Studio asks for a Gradle installation, use that version. The repo does not include an unverified wrapper JAR. From a terminal with Gradle 8.10.2: `gradle :app:assembleDebug`.
4. The debug APK is `app/build/outputs/apk/debug/app-debug.apk`. Install on an Android Studio emulator or a physical test phone via `adb install -r app/build/outputs/apk/debug/app-debug.apk`; alternatively transfer the APK and install it using your phone's package installer.
5. Open HOC Driver Training, go online, add two offers from different merchants, accept both, collect, batch, confirm handoffs, inspect earnings, test a failed handoff and return, log odometer and expenses. Use emulator location controls to test foreground GPS and permission denial. Test with airplane mode as well.
6. CSV exports work in the browser; native file-saving/sharing is not yet implemented. No navigation or phone calls are allowed in this offline build.

GitHub Actions builds the training APK as a temporary artifact on the network PR. Use the artifact only for test devices. A signed live Android build requires a separate package/application policy, verified isolated backend, secure hosted origin, explicit connection configuration, native notifications and background-GPS permission/foreground service design, plus production acceptance. None of that is enabled by this demo.

Do not upload customer data or production credentials to the Android project or CI.
