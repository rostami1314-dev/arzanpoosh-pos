# ArzanPoosh Android compliance and modernization audit

Audit date: 2026-12-22
Target branch: native-android-migration

## Verified baseline

- The current Android wrapper uses Capacitor 6.1.2.
- The CI workflow installs Android SDK 35 and builds only a debug APK.
- The app UI and business logic currently live in a single `index.html` file.
- Persistent business data is stored in browser `localStorage`.
- Camera scanning uses `navigator.mediaDevices.getUserMedia()` and `BarcodeDetector`.
- The app includes voice-input UI; microphone access must be requested only when the user starts that feature.
- No native Android project files are committed; CI generates the Android project on each run.

## Compliance and reliability findings

1. Capacitor 6 is end-of-support and its supported Android target is API 34. This is below the current Google Play requirement for new apps and app updates.
2. Google Play requires API 36 for new apps and updates from 2026-08-31.
3. A debug APK is not a production release. Production distribution needs a release build, a persistent signing identity, and a controlled update path.
4. Installing an APK directly from a browser/file manager can still trigger Android/Play Protect unknown-source or scan prompts. Code cannot legitimately suppress or bypass these user/device security checks.
5. The app must not request SMS, call-log, notification-listener, accessibility, package-install, or broad package-visibility permissions: none are needed for this store-management app.
6. Camera and microphone permissions must be minimal, explained in context, requested only when the user invokes the corresponding feature, and handled gracefully if denied.
7. A public privacy-policy page and accurate Play Console declarations (including Data safety and app-content declarations) are required for Play distribution.
8. The current `localStorage` database cannot simply be discarded during native migration. An explicit, validated import path into Room/SQLite and a tested backup/restore flow are required.

## Required implementation direction

- Build a real Android application using Kotlin, Jetpack Compose, AndroidX ViewModel, Room, DataStore, and WorkManager.
- Keep the existing web application as the migration source/reference until all workflows are ported and verified.
- Import the existing JSON backup format into Room with schema validation, transaction-safe import, duplicate detection, and a rollback-safe process.
- Implement camera scanning through a supported Android camera/permission flow; do not rely on WebView permission behavior.
- Implement voice input through a user-initiated Android speech-recognition flow, with clear fallback to manual entry.
- Keep the minimum supported Android version compatible with the user's Android 10 device (minSdk 29 or lower).
- Target API 36 for the production release and use the matching current Android Gradle Plugin/Gradle/JDK toolchain.
- Produce a signed release APK for controlled direct distribution and an Android App Bundle (AAB) if publishing on Google Play.
- Preserve the same application ID and signing key for in-place updates. If the original signing key is unavailable, an in-place update may not be possible.
- Add automated unit, migration, and UI tests; verify installation, update-over-install, backup/restore, offline operation, and permission-denial behavior on Android 10 and a current Android release.

## Release gate

Do not label a build production-ready until the release artifact is signed, its manifest/permissions are inspected, the migration tests pass, and installation/update tests pass on real devices. Play Protect or Android may still show a one-time scan or source-verification notice for direct APK distribution; the supported route to the least-friction install is a reviewed Play Store release.
