package com.projecttitan.android

import com.google.gson.Gson
import com.google.gson.reflect.TypeToken
import com.projecttitan.android.data.api.ApiEnvelope
import com.projecttitan.android.data.api.InstrumentsResponse
import com.projecttitan.android.data.api.OrderApprovalRequest
import com.projecttitan.android.data.api.RiskStatusResponse
import com.projecttitan.android.data.api.TitanApiService
import com.projecttitan.android.data.local.CachedInstrumentEntity
import com.projecttitan.android.data.local.InstrumentCacheDao
import com.projecttitan.android.data.local.TitanLocalDatabase
import com.projecttitan.android.data.repository.TitanRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import retrofit2.http.GET
import retrofit2.http.POST
import java.time.Instant

/**
 * Milestone 16 Android Security, Gson Serialization, Room Migration, Retrofit Contract & Stale-Data Suite.
 */
class TitanSecurityAndMigrationTest {

    private class MemoryDao : InstrumentCacheDao {
        override fun observeAll(): Flow<List<CachedInstrumentEntity>> = flowOf(emptyList())
        override suspend fun upsertAll(items: List<CachedInstrumentEntity>) = Unit
    }

    private class DummyApi : TitanApiService {
        override suspend fun getInstruments(assetClass: String?, search: String?) = throw IllegalStateException("offline")
        override suspend fun getInstrumentAssetAnalytics(instrumentId: String) = throw IllegalStateException("offline")
        override suspend fun getPortfolios() = throw IllegalStateException("offline")
        override suspend fun getRiskStatus() = throw IllegalStateException("offline")
        override suspend fun requestOrderApproval(bearerToken: String?, body: OrderApprovalRequest) = throw IllegalStateException("blocked")
    }

    @Test
    fun roomMigration1To2MetadataIsDefined() {
        assertEquals(1, TitanLocalDatabase.MIGRATION_1_2.startVersion)
        assertEquals(2, TitanLocalDatabase.MIGRATION_1_2.endVersion)
    }

    @Test
    fun retrofitEndpointsMatchBackendV1Contract() {
        val getInstrumentsPath = TitanApiService::class.java
            .getMethod("getInstruments", String::class.java, String::class.java, kotlin.coroutines.Continuation::class.java)
            .getAnnotation(GET::class.java)?.value
        val getRiskPath = TitanApiService::class.java
            .getMethod("getRiskStatus", kotlin.coroutines.Continuation::class.java)
            .getAnnotation(GET::class.java)?.value
        val approvePath = TitanApiService::class.java
            .getMethod("requestOrderApproval", String::class.java, OrderApprovalRequest::class.java, kotlin.coroutines.Continuation::class.java)
            .getAnnotation(POST::class.java)?.value

        assertEquals("api/v1/instruments", getInstrumentsPath)
        assertEquals("api/v1/risk/status", getRiskPath)
        assertEquals("api/v1/orders/approve", approvePath)
    }

    @Test
    fun gsonDeserializesBackendEnvelopesAccurately() {
        val gson = Gson()
        val instrumentsJson = """
            {
              "requestId": "req-001",
              "timestampUtc": "2026-12-06T15:00:00Z",
              "dataMode": "SIMULATED_RESEARCH",
              "provenanceNote": "Reference Simulated Research Dataset",
              "data": {
                "total": 1,
                "items": [{
                  "id": "inst-nasdaq-msft",
                  "symbol": "MSFT",
                  "canonicalName": "Microsoft Corp",
                  "exchangeCode": "NASDAQ",
                  "assetClass": "EQUITY",
                  "sector": "Technology",
                  "currency": "USD",
                  "lastPrice": 420.5,
                  "changePct": 1.25,
                  "dataMode": "SIMULATED_RESEARCH",
                  "asOfUtc": "2026-12-06T15:00:00Z"
                }]
              }
            }
        """.trimIndent()
        val envType = object : TypeToken<ApiEnvelope<InstrumentsResponse>>() {}.type
        val parsed: ApiEnvelope<InstrumentsResponse> = gson.fromJson(instrumentsJson, envType)
        assertEquals("SIMULATED_RESEARCH", parsed.dataMode)
        assertEquals("MSFT", parsed.data.items.first().symbol)

        val riskJson = """
            {
              "rules": {
                "maxTradeRiskPct": 1.0,
                "dailyLossLimitPct": 2.0,
                "maxDrawdownPct": 10.0,
                "maxPositionPct": 15.0,
                "killSwitchActive": true,
                "capitalPreservationMode": true,
                "updatedAtUtc": "2026-12-06T15:00:00Z"
              }
            }
        """.trimIndent()
        val riskParsed = gson.fromJson(riskJson, RiskStatusResponse::class.java)
        assertTrue(riskParsed.rules.killSwitchActive)
        assertEquals(15.0, riskParsed.rules.maxPositionPct, 0.001)
    }

    @Test
    fun staleMarketDataIsFlaggedVisibly() {
        val repo = TitanRepository(DummyApi(), MemoryDao())
        assertTrue(repo.isMarketDataStale("2020-01-01T00:00:00Z", maxAgeSeconds = 900))
        assertTrue(repo.isMarketDataStale("not-a-timestamp", maxAgeSeconds = 900))
        assertFalse(repo.isMarketDataStale(Instant.now().toString(), maxAgeSeconds = 900))
    }

    @Test(expected = IllegalArgumentException::class)
    fun killSwitchCannotBeBypassedOnAndroidClient() = runTest {
        val repo = TitanRepository(DummyApi(), MemoryDao())
        repo.requestPaperOrderApproval(
            bearerToken = "test-jwt",
            request = OrderApprovalRequest(
                portfolioId = "port-global-core",
                instrumentId = "inst-nasdaq-msft",
                side = "BUY",
                quantity = 1.0,
                executionMode = "PAPER_SIMULATED",
                idempotencyKey = "android-killswitch-001"
            ),
            isOnline = true,
            killSwitchActive = true
        )
    }
}
