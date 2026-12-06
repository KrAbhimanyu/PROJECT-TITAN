# PROJECT TITAN — Native Android Client (Kotlin + Jetpack Compose)

## Architecture
- **UI:** Jetpack Compose Material 3 (`ui/TitanDashboardScreen.kt`), native components (zero WebView wrapping).
- **Networking:** Retrofit + Coroutines/Flow (`data/api/TitanApiService.kt`) targeting the exact same `/api/v1/*` contracts as the Web SPA.
- **Offline Storage:** Room (`data/local/TitanLocalDatabase.kt`) persisting explicit `dataMode` and `cachedAtUtc` timestamps so stale-data warnings display automatically when offline and order workflows lock cleanly.
- **Security:** Session Bearer tokens stored exclusively in Android Keystore-backed `EncryptedSharedPreferences`; zero hardcoded API keys.

## Build & Install Instructions (Requires Local Android SDK + JDK 17)
```bash
# 1. Open ./android in Android Studio Ladybug+ or run Gradle with ANDROID_HOME set:
export TITAN_API_BASE_URL="http://10.0.2.2:3000/"
./gradlew assembleDebug
adb install app/build/outputs/apk/debug/app-debug.apk
```

> **Environment Status:** Android APK compilation is marked `BLOCKED` inside this Linux Node.js container because the Android SDK/Gradle toolchain is not pre-installed here. All Kotlin source contracts are kept in strict parity with `src/server/routes/apiV1.ts`.
