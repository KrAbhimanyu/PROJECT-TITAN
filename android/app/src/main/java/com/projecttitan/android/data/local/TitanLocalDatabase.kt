package com.projecttitan.android.data.local

import androidx.room.Dao
import androidx.room.Database
import androidx.room.Entity
import androidx.room.Insert
import androidx.room.OnConflictStrategy
import androidx.room.PrimaryKey
import androidx.room.Query
import androidx.room.RoomDatabase
import kotlinx.coroutines.flow.Flow

/**
 * Offline read-only Room cache for PROJECT TITAN Android.
 * Explicitly persists dataMode and cachedAtUtc so offline screens always show stale-data warnings
 * and disable order submission when offline.
 */
@Entity(tableName = "cached_instruments")
data class CachedInstrumentEntity(
    @PrimaryKey val id: String,
    val symbol: String,
    val canonicalName: String,
    val exchangeCode: String,
    val assetClass: String,
    val currency: String,
    val lastPrice: Double,
    val changePct: Double,
    val dataMode: String,
    val asOfUtc: String,
    val cachedAtUtc: String
)

@Dao
interface InstrumentCacheDao {
    @Query("SELECT * FROM cached_instruments ORDER BY assetClass ASC, symbol ASC")
    fun observeAll(): Flow<List<CachedInstrumentEntity>>

    @Insert(onConflict = OnConflictStrategy.REPLACE)
    suspend fun upsertAll(items: List<CachedInstrumentEntity>)
}

@Database(entities = [CachedInstrumentEntity::class], version = 1, exportSchema = true)
abstract class TitanLocalDatabase : RoomDatabase() {
    abstract fun instrumentCacheDao(): InstrumentCacheDao
}
