# PROJECT TITAN — Milestone 15 Native Android CI & APK Report

**Report Timestamp (UTC):** 2026-12-06T13:16:00Z  
**Android CI Execution Gate:** `BLOCKED_EXTERNAL`  
**Debug APK Artifact Gate:** `BLOCKED_EXTERNAL` (No APK generated inside container; none fabricated)

---

## 1. Environment Toolchain Audit

| Dependency | Local Container Status | Status Classification |
|---|---|---|
| JDK 17 (`java`, `javac`) | Not installed (`java: not found`, `javac: not found`) | `BLOCKED_EXTERNAL` |
| Android SDK (API 35 / Build Tools) | Not installed | `BLOCKED_EXTERNAL` |
| Gradle Runtime | Managed via `gradle/actions/setup-gradle@v4` (Gradle 8.10.2) on GitHub Actions | `BLOCKED_EXTERNAL` |
| Android Emulator / `adb` | Not installed (`adb: not found`) | `BLOCKED_EXTERNAL` |
| GitHub Actions Runner | No `.git` remote / CI execution inside sandbox | `BLOCKED_EXTERNAL` |

---

## 2. Milestone 15 Android Engineering & CI Enhancements (`IMPLEMENTED_NOT_EXECUTED`)

1. **Hardened CI Workflow (`.github/workflows/android-ci.yml`):**
   - Configured `workflow_dispatch` (with optional `run_emulator_tests` toggle), `actions/setup-java@v4` (Temurin JDK 17), `android-actions/setup-android@v3`, and `gradle/actions/setup-gradle@v4` (Gradle `8.10.2`).
   - Runs `gradle testDebugUnitTest`, `gradle lintDebug`, `gradle assembleDebug`, verifies `.apk` output exists, uploads `project-titan-debug-apk` and test/lint reports for 14 days.
   - Validates release signing strictly via CI secrets (`ANDROID_KEYSTORE_PATH`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) — falls back to `compileReleaseKotlin` when keys are absent, ensuring **zero signing keys are ever committed**.
   - Added dedicated `android-emulator-instrumentation` job using `reactivecircus/android-emulator-runner@v2` (API 34 `google_apis`) to execute `connectedDebugAndroidTest`.
2. **Release Signing & Room Testing Config (`android/app/build.gradle.kts`):**
   - Updated `versionCode = 2`, `versionName = "1.15.0-pilot"`.
   - Added environment-variable-driven `signingConfigs.create("release")` reading `TITAN_KEYSTORE_*` only when set in CI.
   - Added `androidx.room:room-testing:2.6.1` and `androidx.test.ext:junit:1.2.1` for instrumentation migration verification.
3. **Client Risk Guardian & Stale-Data Controls (`TitanRepository.kt`):**
   - Added `isMarketDataStale(asOfUtc, maxAgeSeconds = 900L)` so stale or unparseable timestamps are always flagged visibly.
   - Added non-bypassable `require(!killSwitchActive)` alongside offline and `LIVE_BROKER` order locks inside `requestPaperOrderApproval(...)`.
4. **Expanded Kotlin Unit Test Suite (`TitanSecurityAndMigrationTest.kt`):**
   - Verifies Room `MIGRATION_1_2` metadata (`1 -> 2`).
   - Verifies Retrofit `@GET("api/v1/instruments")` and `@POST("api/v1/orders/approve")` annotations match backend `/api/v1/*`.
   - Verifies stale market-data detection and deterministic kill-switch enforcement.

---

## 3. Verification Matrix

| Check | Status | Notes |
|---|---|---|
| Kotlin / Jetpack Compose / Retrofit / Room / Keystore Source | `IMPLEMENTED_NOT_EXECUTED` | Preserved and hardened in `android/` |
| CI Workflow & Emulator Instrumentation Config | `IMPLEMENTED_NOT_EXECUTED` | Authored in `.github/workflows/android-ci.yml` |
| JDK 17 Compilation & Unit Test Execution | `BLOCKED_EXTERNAL` | Requires GitHub Actions `ubuntu-latest` runner |
| Debug APK Generation (`app-debug.apk`) | `BLOCKED_EXTERNAL` | No APK built yet; must run CI externally |
| Release Keystore Signing | `BLOCKED_EXTERNAL` | Must provision external Play App Signing / CI secret |
