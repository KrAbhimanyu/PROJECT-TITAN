package com.projecttitan.android.data.security

import android.content.Context
import android.content.SharedPreferences
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey

/**
 * Hardware-backed Android Keystore storage for PROJECT TITAN session bearer tokens.
 * Never persists raw credentials or broker secrets in plaintext SharedPreferences.
 */
class TitanSecureStorage(context: Context) {

    private val masterKey: MasterKey = MasterKey.Builder(context)
        .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
        .build()

    private val prefs: SharedPreferences = EncryptedSharedPreferences.create(
        context,
        "titan_secure_keystore_prefs",
        masterKey,
        EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
        EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
    )

    fun saveSessionToken(token: String) {
        prefs.edit().putString(KEY_BEARER_TOKEN, token).apply()
    }

    fun getSessionToken(): String? = prefs.getString(KEY_BEARER_TOKEN, null)

    fun clearSession() {
        prefs.edit().remove(KEY_BEARER_TOKEN).apply()
    }

    companion object {
        private const val KEY_BEARER_TOKEN = "titan_session_bearer"
    }
}
