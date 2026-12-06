package com.projecttitan.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.room.Room
import com.projecttitan.android.data.local.TitanLocalDatabase
import com.projecttitan.android.ui.TitanDashboardScreen

/**
 * Native Jetpack Compose Entry Activity for PROJECT TITAN Android.
 * Uses Room offline read-only cache with non-destructive migrations and Hardware Keystore token storage.
 */
class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val localDb = Room.databaseBuilder(
            applicationContext,
            TitanLocalDatabase::class.java,
            "titan_offline_cache.db"
        )
            .addMigrations(TitanLocalDatabase.MIGRATION_1_2)
            .build()

        setContent {
            MaterialTheme {
                Surface {
                    val cachedInstruments by localDb
                        .instrumentCacheDao()
                        .observeAll()
                        .collectAsState(initial = emptyList())
                    val isOffline = remember { mutableStateOf(true) }
                    val killSwitchActive = remember { mutableStateOf(false) }

                    TitanDashboardScreen(
                        instruments = cachedInstruments,
                        isOfflineCache = isOffline.value,
                        killSwitchActive = killSwitchActive.value,
                        onSelectInstrument = { _ -> }
                    )
                }
            }
        }
    }
}
