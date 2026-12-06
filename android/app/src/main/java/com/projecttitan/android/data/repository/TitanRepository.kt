package com.projecttitan.android.data.repository

import com.projecttitan.android.data.api.InstrumentDto
import com.projecttitan.android.data.api.OrderApprovalDto
import com.projecttitan.android.data.api.OrderApprovalRequest
import com.projecttitan.android.data.api.TitanApiService
import com.projecttitan.android.data.local.CachedInstrumentEntity
import com.projecttitan.android.data.local.InstrumentCacheDao
import kotlinx.coroutines.flow.Flow
import java.time.Instant

data class SyncResult(
    val instruments: List<InstrumentDto>,
    val isOfflineFallback: Boolean,
    val dataMode: String,
    val syncedAtUtc: String
)

/**
 * Offline-safe repository matching PROJECT TITAN Web /api/v1/* contracts.
 * Enforces:
 * 1. Online fetch updates Room cache with explicit dataMode & cachedAtUtc.
 * 2. Offline mode falls back to read-only cache with isOfflineFallback = true.
 * 3. Order approval submission is explicitly blocked when offline or in LIVE_BROKER mode.
 */
class TitanRepository(
    private val api: TitanApiService,
    private val cacheDao: InstrumentCacheDao
) {
    fun observeCachedInstruments(): Flow<List<CachedInstrumentEntity>> = cacheDao.observeAll()

    suspend fun refreshInstruments(assetClass: String? = null): SyncResult {
        val nowUtc = Instant.now().toString()
        return try {
            val response = api.getInstruments(assetClass = assetClass)
            val entities = response.data.items.map { dto ->
                CachedInstrumentEntity(
                    id = dto.id,
                    symbol = dto.symbol,
                    canonicalName = dto.canonicalName,
                    exchangeCode = dto.exchangeCode,
                    assetClass = dto.assetClass,
                    sector = dto.sector,
                    currency = dto.currency,
                    lastPrice = dto.lastPrice,
                    changePct = dto.changePct,
                    dataMode = dto.dataMode,
                    asOfUtc = dto.asOfUtc,
                    cachedAtUtc = nowUtc
                )
            }
            cacheDao.upsertAll(entities)
            SyncResult(
                instruments = response.data.items,
                isOfflineFallback = false,
                dataMode = response.dataMode,
                syncedAtUtc = nowUtc
            )
        } catch (_: Exception) {
            SyncResult(
                instruments = emptyList(),
                isOfflineFallback = true,
                dataMode = "OFFLINE_CACHED_STALE",
                syncedAtUtc = nowUtc
            )
        }
    }

    fun isMarketDataStale(asOfUtc: String, maxAgeSeconds: Long = 900L): Boolean {
        return try {
            val observed = Instant.parse(asOfUtc)
            val ageSec = Instant.now().epochSecond - observed.epochSecond
            ageSec > maxAgeSeconds
        } catch (_: Exception) {
            true
        }
    }

    suspend fun requestPaperOrderApproval(
        bearerToken: String?,
        request: OrderApprovalRequest,
        isOnline: Boolean,
        killSwitchActive: Boolean = false
    ): OrderApprovalDto {
        require(isOnline) {
            "Order approval blocked while device is offline. Reconnect to verify Risk Guardian state."
        }
        require(!killSwitchActive) {
            "Risk Guardian kill switch is ENGAGED — Android client cannot bypass risk controls."
        }
        require(request.executionMode != "LIVE_BROKER") {
            "LIVE_BROKER execution is deterministically locked pending licensed exchange feed and broker OAuth."
        }
        val authHeader = bearerToken?.let { "Bearer $it" }
        return api.requestOrderApproval(authHeader, request).data
    }
}
