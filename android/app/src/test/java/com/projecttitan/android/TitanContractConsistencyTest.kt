package com.projecttitan.android

import com.projecttitan.android.data.api.OrderApprovalRequest
import com.projecttitan.android.data.api.TitanApiService
import com.projecttitan.android.data.local.CachedInstrumentEntity
import com.projecttitan.android.data.local.InstrumentCacheDao
import com.projecttitan.android.data.repository.TitanRepository
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.flowOf
import kotlinx.coroutines.test.runTest
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test

/**
 * Verifies Android /api/v1/* contract invariants, offline order blocking, and LIVE_BROKER lock parity with Web.
 */
class TitanContractConsistencyTest {

    private class StubDao : InstrumentCacheDao {
        override fun observeAll(): Flow<List<CachedInstrumentEntity>> = flowOf(emptyList())
        override suspend fun upsertAll(items: List<CachedInstrumentEntity>) = Unit
    }

    private class FailingApi : TitanApiService {
        override suspend fun getInstruments(assetClass: String?, search: String?) =
            throw IllegalStateException("Network unavailable")
        override suspend fun getInstrumentAssetAnalytics(instrumentId: String) =
            throw IllegalStateException("Network unavailable")
        override suspend fun getPortfolios() =
            throw IllegalStateException("Network unavailable")
        override suspend fun getRiskStatus() =
            throw IllegalStateException("Network unavailable")
        override suspend fun requestOrderApproval(bearerToken: String?, body: OrderApprovalRequest) =
            throw IllegalStateException("Should not be called")
    }

    @Test
    fun offlineRefreshReturnsStaleFallbackSafely() = runTest {
        val repo = TitanRepository(FailingApi(), StubDao())
        val result = repo.refreshInstruments()
        assertTrue(result.isOfflineFallback)
        assertEquals("OFFLINE_CACHED_STALE", result.dataMode)
    }

    @Test(expected = IllegalArgumentException::class)
    fun offlineOrderApprovalIsBlocked() = runTest {
        val repo = TitanRepository(FailingApi(), StubDao())
        repo.requestPaperOrderApproval(
            bearerToken = null,
            request = OrderApprovalRequest(
                portfolioId = "port-global-core",
                instrumentId = "inst-nasdaq-msft",
                side = "BUY",
                quantity = 2.0,
                executionMode = "PAPER_SIMULATED",
                idempotencyKey = "android-test-001"
            ),
            isOnline = false
        )
    }

    @Test(expected = IllegalArgumentException::class)
    fun liveBrokerExecutionIsDeterministicallyBlocked() = runTest {
        val repo = TitanRepository(FailingApi(), StubDao())
        repo.requestPaperOrderApproval(
            bearerToken = "token",
            request = OrderApprovalRequest(
                portfolioId = "port-global-core",
                instrumentId = "inst-nasdaq-msft",
                side = "BUY",
                quantity = 2.0,
                executionMode = "LIVE_BROKER",
                idempotencyKey = "android-test-live-001"
            ),
            isOnline = true
        )
    }
}
