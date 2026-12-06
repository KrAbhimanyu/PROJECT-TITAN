package com.projecttitan.android.data.api

import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Header
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Shared REST contract matching PROJECT TITAN /api/v1/* backend endpoints.
 * Web and Native Android consume identical deterministic calculations and Risk Guardian decisions.
 */
data class ApiEnvelope<T>(
    val requestId: String,
    val timestampUtc: String,
    val dataMode: String,
    val provenanceNote: String,
    val data: T
)

data class InstrumentDto(
    val id: String,
    val symbol: String,
    val canonicalName: String,
    val exchangeCode: String,
    val assetClass: String,
    val sector: String,
    val currency: String,
    val lastPrice: Double,
    val changePct: Double,
    val dataMode: String,
    val asOfUtc: String
)

data class InstrumentsResponse(val items: List<InstrumentDto>, val total: Int)

data class RiskRulesDto(
    val maxTradeRiskPct: Double,
    val dailyLossLimitPct: Double,
    val maxDrawdownPct: Double,
    val maxPositionPct: Double,
    val killSwitchActive: Boolean,
    val capitalPreservationMode: Boolean,
    val updatedAtUtc: String
)

data class RiskStatusResponse(val rules: RiskRulesDto)

data class OrderApprovalRequest(
    val portfolioId: String,
    val instrumentId: String,
    val side: String,
    val quantity: Double,
    val orderType: String = "MARKET",
    val executionMode: String = "PAPER_SIMULATED",
    val idempotencyKey: String
)

data class OrderApprovalDto(
    val approvalId: String,
    val exactOrderHash: String,
    val status: String,
    val expiresAtUtc: String
)

data class AssetAnalyticsResponse(
    val instrumentId: String,
    val symbol: String,
    val assetClass: String,
    val applicableRiskRules: List<String>,
    val disallowedEquityMetricsOmitted: Boolean
)

data class PortfolioSummaryDto(
    val totalEquityUsd: Double,
    val cashUsd: Double,
    val investedUsd: Double
)

data class PortfoliosResponse(
    val summary: PortfolioSummaryDto
)

interface TitanApiService {
    @GET("api/v1/instruments")
    suspend fun getInstruments(
        @Query("assetClass") assetClass: String? = null,
        @Query("search") search: String? = null
    ): ApiEnvelope<InstrumentsResponse>

    @GET("api/v1/instruments/{id}/asset-analytics")
    suspend fun getInstrumentAssetAnalytics(
        @Path("id") instrumentId: String
    ): ApiEnvelope<AssetAnalyticsResponse>

    @GET("api/v1/portfolios")
    suspend fun getPortfolios(): ApiEnvelope<PortfoliosResponse>

    @GET("api/v1/risk/status")
    suspend fun getRiskStatus(): ApiEnvelope<RiskStatusResponse>

    @POST("api/v1/orders/approve")
    suspend fun requestOrderApproval(
        @Header("Authorization") bearerToken: String?,
        @Body body: OrderApprovalRequest
    ): ApiEnvelope<OrderApprovalDto>
}
