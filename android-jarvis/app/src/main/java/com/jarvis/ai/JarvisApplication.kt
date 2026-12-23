package com.jarvis.ai

import android.app.Application
import com.jarvis.ai.data.local.ChatRepository
import com.jarvis.ai.data.local.JarvisDatabase
import com.jarvis.ai.data.local.SettingsStore
import com.jarvis.ai.data.remote.JarvisApiClient

class JarvisApplication : Application() {
    val database: JarvisDatabase by lazy { JarvisDatabase.getInstance(this) }
    val chatRepository: ChatRepository by lazy { ChatRepository(database.chatDao()) }
    val settingsStore: SettingsStore by lazy { SettingsStore(this) }
    val apiClient: JarvisApiClient by lazy { JarvisApiClient() }
}
