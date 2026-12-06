# PROJECT TITAN — Native Android Release Verification & CI Audit Report (Milestone 12)

**Audit Date (UTC):** 2026-12-05  
**Overall Release Status:** `BLOCKED_EXTERNAL` (No JDK 17, Android SDK 35, Gradle binary, ADB, Android Emulator, or GitHub Actions runner in local container)  
**Source & Contract Parity Status:** `PARTIALLY_VERIFIED` (Static Kotlin/Gradle audit & `/api/v1/*` contract DTO alignment verified; compilation & APK assembly remain unexecuted)

---

## 1. Independent Source Audit & Real Defects Fixed in Milestone 12

During independent static inspection of `android/`, three genuine build/data defects were identified and remediated so the GitHub Actions workflow can compile cleanly once executed on an external runner:

1. **Missing Interface Overrides in Unit Test Stub (`TitanContractConsistencyTest.kt`):** `FailingApi` omitted `getInstrumentAssetAnalytics(instrumentId: String)` and `getPortfolios()`, which were added to `TitanApiService` in Milestone 11. **Fixed:** Implemented both overrides in `FailingApi`.
2. **Dropped `sector` Field During Room Sync (`TitanRepository.kt`):** `refreshInstruments()` mapped `InstrumentDto` to `CachedInstrumentEntity` without forwarding `sector = dto.sector` (falling back to `"General"`). **Fixed:** Mapped `sector = dto.sector` directly into Room cache persistence.
3. **Missing Release ProGuard File (`android/app/proguard-rules.pro`):** `android/app/build.gradle.kts` referenced `proguard-rules.pro` in the `release` build type, but the file did not exist. **Fixed:** Authored `android/app/proguard-rules.pro` preserving Retrofit/Gson DTOs and Room entities.

---

## 2. File-by-File Verification Status

| Artifact | Verification Scope | Milestone 12 Status |
| --- | --- | --- |
| `android/settings.gradle.kts` & `android/build.gradle.kts` | AGP `8.7.2`, Kotlin `2.0.21`, Compose plugin, KSP `2.0.21-1.0.27` | `IMPLEMENTED` |
| `android/app/build.gradle.kts` & `android/app/proguard-rules.pro` | `compileSdk = 35`, `minSdk = 26`, JDK 17 target, Compose BOM, Retrofit 2.11, Room 2.6, `security-crypto` | `IMPLEMENTED` |
| `android/gradle/wrapper/gradle-wrapper.properties` | Pinned Gradle `8.10.2` wrapper configuration | `IMPLEMENTED` |
| `android/app/src/main/AndroidManifest.xml` | `allowBackup="false"`, `usesCleartextTraffic="false"` (HTTPS-only) | `PARTIALLY_VERIFIED` |
| `TitanApiService.kt` | Exact field-by-field DTO parity with `/api/v1/instruments`, `/instruments/:id/asset-analytics`, `/portfolios`, `/risk/status`, `/orders/approve` (verified by Vitest contract suite) | `VERIFIED` (Contract Parity) |
| `TitanLocalDatabase.kt` | Room v2 schema with explicit `MIGRATION_1_2` (`ALTER TABLE cached_instruments ADD COLUMN sector`) | `IMPLEMENTED` |
| `TitanSecureStorage.kt` | Hardware-backed Android Keystore `EncryptedSharedPreferences` (`AES256_GCM` / `AES256_SIV`) | `IMPLEMENTED` |
| `TitanRepository.kt` | Online sync -> Room cache -> offline stale fallback (`OFFLINE_CACHED_STALE`); blocks offline & `LIVE_BROKER` orders | `IMPLEMENTED` |
| `MainActivity.kt` & `TitanDashboardScreen.kt` | Jetpack Compose Material 3 entry point & Risk Guardian provenance UI | `IMPLEMENTED` |
| `TitanContractConsistencyTest.kt` | JUnit tests for offline fallback, offline order block, and `LIVE_BROKER` lock | `IMPLEMENTED` (Unexecuted) |
| `.github/workflows/android-ci.yml` | GitHub Actions workflow (`ubuntu-latest`, Temurin JDK 17, Android SDK, Gradle 8.10.2) | `BLOCKED_EXTERNAL` |

---

## 3. Explicit External Blockers (Not Claimed as Executed)

Direct container command inspection confirmed:
- `java`, `javac`, `gradle`, `adb`, `emulator`, and `gh` CLI are **not installed** in the sandbox container.
- The workspace is not connected to a remote Git repository (`git status` returns `not a git repository`), preventing remote GitHub Actions triggering from inside this container.

**Unverified until executed on an external runner with JDK 17 + Android SDK 35:**
- `gradle testDebugUnitTest`
- `gradle lintDebug`
- `gradle assembleDebug` (Debug APK generation)
- Android emulator installation & runtime Keystore / Room migration instrumentation tests

**Release Decision for Android Client:** `NOT_APPROVED_FOR_PRODUCTION` until the GitHub Actions CI run passes cleanly, produces a verified APK artifact, and passes emulator instrumentation verification.
