package com.jarvis.ai.data.local

import android.content.Context
import android.content.SharedPreferences
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import androidx.security.crypto.EncryptedSharedPreferences
import androidx.security.crypto.MasterKey
import com.jarvis.ai.BuildConfig
import com.jarvis.ai.data.model.ConnectionMode
import com.jarvis.ai.data.model.LanguageMode
import com.jarvis.ai.data.model.UserSettings
import com.jarvis.ai.data.util.JarvisTextUtils
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.dataStore by preferencesDataStore(name = "jarvis_settings")

/**
 * Stores non-sensitive user preferences in DataStore and optional personal API keys
 * strictly in Android Keystore-backed EncryptedSharedPreferences.
 */
class SettingsStore(private val context: Context) {

    private object Keys {
        val OWNER_NAME = stringPreferencesKey("owner_name")
        val LANGUAGE_MODE = stringPreferencesKey("language_mode")
        val AUTO_SPEAK = booleanPreferencesKey("auto_speak")
        val HANDS_FREE_WAKE = booleanPreferencesKey("hands_free_wake")
        val SPEECH_RATE = floatPreferencesKey("speech_rate")
        val CONNECTION_MODE = stringPreferencesKey("connection_mode")
        val BACKEND_URL = stringPreferencesKey("backend_url")
    }

    private companion object {
        const val SECURE_PREFS_NAME = "jarvis_secure_prefs"
        const val KEY_GEMINI_API_KEY = "gemini_api_key"
    }

    private val encryptedPrefs: SharedPreferences? by lazy {
        runCatching {
            val masterKey = MasterKey.Builder(context)
                .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                .build()
            EncryptedSharedPreferences.create(
                context,
                SECURE_PREFS_NAME,
                masterKey,
                EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM
            )
        }.getOrNull()
    }

    val settingsFlow: Flow<UserSettings> = context.dataStore.data.map { prefs ->
        val rawLang = prefs[Keys.LANGUAGE_MODE] ?: LanguageMode.AUTO.code
        val langMode = LanguageMode.entries.firstOrNull { it.code == rawLang } ?: LanguageMode.AUTO
        val rawConn = prefs[Keys.CONNECTION_MODE] ?: defaultConnectionMode().id
        val connMode = ConnectionMode.entries.firstOrNull { it.id == rawConn } ?: defaultConnectionMode()
        val savedBackend = prefs[Keys.BACKEND_URL] ?: BuildConfig.JARVIS_BACKEND_URL

        UserSettings(
            ownerName = JarvisTextUtils.resolveOwnerName(prefs[Keys.OWNER_NAME]),
            languageMode = langMode,
            autoSpeak = prefs[Keys.AUTO_SPEAK] ?: true,
            handsFreeWakeWord = prefs[Keys.HANDS_FREE_WAKE] ?: true,
            speechRate = (prefs[Keys.SPEECH_RATE] ?: 0.98f).coerceIn(0.7f, 1.35f),
            connectionMode = connMode,
            backendUrl = savedBackend.trim().trimEnd('/')
        )
    }

    private fun defaultConnectionMode(): ConnectionMode {
        return if (BuildConfig.JARVIS_BACKEND_URL.isNotBlank()) {
            ConnectionMode.BACKEND_PROXY
        } else if (BuildConfig.GEMINI_API_KEY.isNotBlank()) {
            ConnectionMode.DIRECT_API
        } else {
            ConnectionMode.BACKEND_PROXY
        }
    }

    suspend fun updateOwnerName(name: String) {
        context.dataStore.edit { prefs ->
            prefs[Keys.OWNER_NAME] = JarvisTextUtils.resolveOwnerName(name)
        }
    }

    suspend fun updateLanguageMode(mode: LanguageMode) {
        context.dataStore.edit { prefs ->
            prefs[Keys.LANGUAGE_MODE] = mode.code
        }
    }

    suspend fun updateAutoSpeak(enabled: Boolean) {
        context.dataStore.edit { prefs ->
            prefs[Keys.AUTO_SPEAK] = enabled
        }
    }

    suspend fun updateHandsFreeWake(enabled: Boolean) {
        context.dataStore.edit { prefs ->
            prefs[Keys.HANDS_FREE_WAKE] = enabled
        }
    }

    suspend fun updateSpeechRate(rate: Float) {
        context.dataStore.edit { prefs ->
            prefs[Keys.SPEECH_RATE] = rate.coerceIn(0.7f, 1.35f)
        }
    }

    suspend fun updateConnectionMode(mode: ConnectionMode) {
        context.dataStore.edit { prefs ->
            prefs[Keys.CONNECTION_MODE] = mode.id
        }
    }

    suspend fun updateBackendUrl(url: String) {
        context.dataStore.edit { prefs ->
            prefs[Keys.BACKEND_URL] = url.trim().trimEnd('/')
        }
    }

    /**
     * Reads the optional personal API key from Keystore-encrypted prefs, falling back
     * to BuildConfig.GEMINI_API_KEY injected from gitignored local.properties at build time.
     */
    fun getEffectiveApiKey(): String {
        val stored = encryptedPrefs?.getString(KEY_GEMINI_API_KEY, "")?.trim().orEmpty()
        return stored.ifEmpty { BuildConfig.GEMINI_API_KEY.trim() }
    }

    fun hasStoredLocalApiKey(): Boolean {
        return !encryptedPrefs?.getString(KEY_GEMINI_API_KEY, "").isNullOrBlank()
    }

    fun hasBuildConfigApiKey(): Boolean = BuildConfig.GEMINI_API_KEY.isNotBlank()

    fun isSecureStorageAvailable(): Boolean = encryptedPrefs != null

    fun saveLocalApiKey(apiKey: String): Boolean {
        val prefs = encryptedPrefs ?: return false
        val cleaned = apiKey.trim()
        prefs.edit().putString(KEY_GEMINI_API_KEY, cleaned).apply()
        return true
    }

    fun clearLocalApiKey() {
        encryptedPrefs?.edit()?.remove(KEY_GEMINI_API_KEY)?.apply()
    }
}
