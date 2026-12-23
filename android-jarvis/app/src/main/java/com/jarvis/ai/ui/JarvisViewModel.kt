package com.jarvis.ai.ui

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.viewModelScope
import com.jarvis.ai.JarvisApplication
import com.jarvis.ai.data.model.ChatMessageItem
import com.jarvis.ai.data.model.ConnectionMode
import com.jarvis.ai.data.model.CoreStatus
import com.jarvis.ai.data.model.DifficultyLevel
import com.jarvis.ai.data.model.LanguageMode
import com.jarvis.ai.data.model.MicState
import com.jarvis.ai.data.model.StudyMode
import com.jarvis.ai.data.model.StudyResult
import com.jarvis.ai.data.model.UserSettings
import com.jarvis.ai.data.util.JarvisTextUtils
import com.jarvis.ai.voice.JarvisSpeechManager
import com.jarvis.ai.voice.JarvisVoiceRecognizer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharingStarted
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.combine
import kotlinx.coroutines.flow.stateIn
import kotlinx.coroutines.flow.update
import kotlinx.coroutines.launch
import java.util.UUID

data class StudyUiState(
    val topic: String = "",
    val mode: StudyMode = StudyMode.EXPLAIN,
    val language: String = "en-US",
    val level: DifficultyLevel = DifficultyLevel.INTERMEDIATE,
    val isLoading: Boolean = false,
    val error: String? = null,
    val result: StudyResult? = null
)

data class AssistantUiState(
    val hasMicPermission: Boolean = false,
    val isThinking: Boolean = false,
    val lastError: String? = null,
    val statusNote: String = "Tap the core or speak \"Hey JARVIS\"",
    val lastSpokenMessageId: String? = null,
    val hasGreeted: Boolean = false,
    val storedKeyPresent: Boolean = false,
    val buildConfigKeyPresent: Boolean = false,
    val secureStorageReady: Boolean = false
)

class JarvisViewModel(application: Application) : AndroidViewModel(application) {

    private val app = application as JarvisApplication
    private val chatRepo = app.chatRepository
    private val settingsStore = app.settingsStore
    private val apiClient = app.apiClient

    private val _assistantState = MutableStateFlow(
        AssistantUiState(
            storedKeyPresent = settingsStore.hasStoredLocalApiKey(),
            buildConfigKeyPresent = settingsStore.hasBuildConfigApiKey(),
            secureStorageReady = settingsStore.isSecureStorageAvailable()
        )
    )
    val assistantState: StateFlow<AssistantUiState> = _assistantState.asStateFlow()

    private val _studyState = MutableStateFlow(StudyUiState())
    val studyState: StateFlow<StudyUiState> = _studyState.asStateFlow()

    val settings: StateFlow<UserSettings> = settingsStore.settingsFlow.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = UserSettings()
    )

    val messages: StateFlow<List<ChatMessageItem>> = chatRepo.messages.stateIn(
        scope = viewModelScope,
        started = SharingStarted.WhileSubscribed(5000),
        initialValue = emptyList()
    )

    val speechManager = JarvisSpeechManager(
        context = application,
        onSpeakingFinished = {
            if (_assistantState.value.statusNote.startsWith("Speaking")) {
                _assistantState.update { it.copy(statusNote = "Ready") }
            }
        }
    )

    private val voiceRecognizer = JarvisVoiceRecognizer(
        context = application,
        onFinalTranscript = { transcript -> handleVoiceTranscript(transcript) },
        onErrorMessage = { msg, silent ->
            if (!silent) {
                _assistantState.update { it.copy(lastError = msg, statusNote = msg) }
            } else {
                _assistantState.update { it.copy(statusNote = msg) }
            }
        }
    )

    val partialTranscript: StateFlow<String> = voiceRecognizer.partialText
    val micRmsLevel: StateFlow<Float> = voiceRecognizer.rmsLevel
    val speechPulse: StateFlow<Float> = speechManager.speechPulse
    val ttsError: StateFlow<String?> = speechManager.ttsError

    val coreStatus: StateFlow<CoreStatus> = combine(
        voiceRecognizer.isListening,
        _assistantState,
        speechManager.isSpeaking
    ) { listening, state, speaking ->
        when {
            speaking -> CoreStatus.SPEAKING
            state.isThinking -> CoreStatus.THINKING
            listening -> CoreStatus.LISTENING
            else -> CoreStatus.STANDBY
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), CoreStatus.STANDBY)

    val micState: StateFlow<MicState> = combine(
        voiceRecognizer.isListening,
        speechManager.isSpeaking,
        _assistantState
    ) { listening, speaking, state ->
        when {
            !voiceRecognizer.isAvailable() -> MicState.UNAVAILABLE
            !state.hasMicPermission -> MicState.PERMISSION_REQUIRED
            speaking -> MicState.SPEAKING
            listening -> MicState.LISTENING
            else -> MicState.READY
        }
    }.stateIn(viewModelScope, SharingStarted.WhileSubscribed(5000), MicState.PERMISSION_REQUIRED)

    fun setMicPermissionGranted(granted: Boolean) {
        _assistantState.update {
            it.copy(
                hasMicPermission = granted,
                statusNote = if (granted) {
                    "Ready — tap the core to speak"
                } else {
                    "Microphone permission needed for voice input"
                }
            )
        }
    }

    fun toggleListening() {
        if (speechManager.isSpeaking.value) {
            speechManager.stop()
            _assistantState.update { it.copy(statusNote = "Ready") }
            return
        }
        if (voiceRecognizer.isListening.value) {
            voiceRecognizer.stopListening()
            _assistantState.update { it.copy(statusNote = "Ready") }
            return
        }
        if (!_assistantState.value.hasMicPermission) {
            _assistantState.update {
                it.copy(lastError = "Grant microphone permission to use voice input.")
            }
            return
        }
        val langTag = when (settings.value.languageMode) {
            LanguageMode.TA_IN -> "ta-IN"
            LanguageMode.EN_IN, LanguageMode.AUTO -> "en-IN"
        }
        _assistantState.update { it.copy(lastError = null, statusNote = "Listening ($langTag)...") }
        voiceRecognizer.startListening(langTag)
    }

    fun stopSpeaking() {
        speechManager.stop()
        _assistantState.update { it.copy(statusNote = "Ready") }
    }

    fun clearError() {
        _assistantState.update { it.copy(lastError = null) }
        speechManager.clearError()
    }

    private fun handleVoiceTranscript(transcript: String) {
        val currentSettings = settings.value
        val wake = JarvisTextUtils.matchWakePhrase(transcript)

        if (currentSettings.handsFreeWakeWord && wake.matched && wake.command.isBlank()) {
            val lang = JarvisTextUtils.detectReplyLanguage(transcript, currentSettings.languageMode)
            val greeting = JarvisTextUtils.buildGreeting(currentSettings.ownerName, lang)
            viewModelScope.launch {
                val msg = ChatMessageItem(
                    id = UUID.randomUUID().toString(),
                    role = "assistant",
                    text = greeting,
                    spokenText = greeting,
                    language = lang,
                    source = "voice"
                )
                chatRepo.saveMessage(msg)
                _assistantState.update { it.copy(hasGreeted = true, statusNote = "Speaking response...") }
                speakMessage(msg, force = true)
            }
            return
        }

        val query = if (wake.matched && wake.command.isNotBlank()) wake.command else transcript
        sendUserMessage(query, source = "voice")
    }

    fun sendUserMessage(rawText: String, source: String = "text") {
        val cleanText = rawText.trim()
        if (cleanText.isEmpty() || _assistantState.value.isThinking) return

        val currentSettings = settings.value
        val userLang = JarvisTextUtils.detectReplyLanguage(cleanText, currentSettings.languageMode)
        val userMsg = ChatMessageItem(
            id = UUID.randomUUID().toString(),
            role = "user",
            text = cleanText,
            spokenText = cleanText,
            language = userLang,
            source = source
        )

        viewModelScope.launch {
            voiceRecognizer.stopListening()
            _assistantState.update {
                it.copy(isThinking = true, lastError = null, statusNote = "Thinking...")
            }
            chatRepo.saveMessage(userMsg)

            runCatching {
                apiClient.sendChat(
                    message = cleanText,
                    history = messages.value,
                    settings = currentSettings,
                    apiKeyProvider = { settingsStore.getEffectiveApiKey() }
                )
            }.onSuccess { payload ->
                val assistantMsg = ChatMessageItem(
                    id = UUID.randomUUID().toString(),
                    role = "assistant",
                    text = payload.reply,
                    spokenText = payload.spokenText ?: payload.reply,
                    language = payload.speechLang,
                    source = source
                )
                chatRepo.saveMessage(assistantMsg)
                _assistantState.update {
                    it.copy(
                        isThinking = false,
                        statusNote = if (currentSettings.autoSpeak) "Speaking response..." else "Ready",
                        lastSpokenMessageId = assistantMsg.id
                    )
                }
                if (currentSettings.autoSpeak) {
                    speakMessage(assistantMsg, force = false)
                }
            }.onFailure { err ->
                val msg = err.message ?: "Failed to get a response from JARVIS."
                _assistantState.update {
                    it.copy(isThinking = false, lastError = msg, statusNote = "Ready")
                }
            }
        }
    }

    fun replayMessage(message: ChatMessageItem) {
        speakMessage(message, force = true)
    }

    fun speakText(text: String, language: String) {
        val utteranceId = UUID.randomUUID().toString()
        val currentSettings = settings.value
        viewModelScope.launch {
            val proxyAudio = apiClient.fetchProxyTts(text, language, currentSettings)
            if (proxyAudio != null) {
                val played = speechManager.playBase64Audio(
                    audioBase64 = proxyAudio.audioBase64,
                    language = proxyAudio.language,
                    utteranceId = utteranceId,
                    force = true
                )
                if (played) return@launch
            }
            speechManager.speak(
                text = text,
                languageHint = language,
                rate = currentSettings.speechRate,
                utteranceId = utteranceId,
                force = true
            )
        }
    }

    private fun speakMessage(message: ChatMessageItem, force: Boolean) {
        val currentSettings = settings.value
        val spoken = message.spokenText.ifBlank { message.text }
        viewModelScope.launch {
            val proxyAudio = apiClient.fetchProxyTts(spoken, message.language, currentSettings)
            if (proxyAudio != null) {
                val played = speechManager.playBase64Audio(
                    audioBase64 = proxyAudio.audioBase64,
                    language = proxyAudio.language,
                    utteranceId = message.id,
                    force = force
                )
                if (played) return@launch
            }
            speechManager.speak(
                text = spoken,
                languageHint = message.language,
                rate = currentSettings.speechRate,
                utteranceId = message.id,
                force = force
            )
        }
    }

    // Study Assistant actions
    fun updateStudyTopic(topic: String) {
        _studyState.update { it.copy(topic = topic) }
    }

    fun updateStudyMode(mode: StudyMode) {
        _studyState.update { it.copy(mode = mode) }
    }

    fun updateStudyLanguage(language: String) {
        _studyState.update { it.copy(language = language) }
    }

    fun updateStudyLevel(level: DifficultyLevel) {
        _studyState.update { it.copy(level = level) }
    }

    fun generateStudy() {
        val current = _studyState.value
        if (current.topic.isBlank() || current.isLoading) return

        viewModelScope.launch {
            _studyState.update { it.copy(isLoading = true, error = null) }
            runCatching {
                apiClient.generateStudy(
                    topic = current.topic,
                    mode = current.mode,
                    studyLang = current.language,
                    level = current.level,
                    settings = settings.value,
                    apiKeyProvider = { settingsStore.getEffectiveApiKey() }
                )
            }.onSuccess { result ->
                _studyState.update { it.copy(isLoading = false, result = result) }
                if (settings.value.autoSpeak && result.spokenIntro.isNotBlank()) {
                    speakText(result.spokenIntro, result.speechLang)
                }
            }.onFailure { err ->
                _studyState.update {
                    it.copy(
                        isLoading = false,
                        error = err.message ?: "Could not generate study material."
                    )
                }
            }
        }
    }

    // Settings actions
    fun updateOwnerName(name: String) = viewModelScope.launch { settingsStore.updateOwnerName(name) }
    fun updateLanguageMode(mode: LanguageMode) = viewModelScope.launch { settingsStore.updateLanguageMode(mode) }
    fun updateAutoSpeak(enabled: Boolean) = viewModelScope.launch { settingsStore.updateAutoSpeak(enabled) }
    fun updateHandsFreeWake(enabled: Boolean) = viewModelScope.launch { settingsStore.updateHandsFreeWake(enabled) }
    fun updateSpeechRate(rate: Float) = viewModelScope.launch { settingsStore.updateSpeechRate(rate) }
    fun updateConnectionMode(mode: ConnectionMode) = viewModelScope.launch { settingsStore.updateConnectionMode(mode) }
    fun updateBackendUrl(url: String) = viewModelScope.launch { settingsStore.updateBackendUrl(url) }

    fun saveLocalApiKey(key: String): Boolean {
        val ok = settingsStore.saveLocalApiKey(key)
        _assistantState.update { it.copy(storedKeyPresent = settingsStore.hasStoredLocalApiKey()) }
        return ok
    }

    fun clearLocalApiKey() {
        settingsStore.clearLocalApiKey()
        _assistantState.update { it.copy(storedKeyPresent = false) }
    }

    fun clearChatHistory() = viewModelScope.launch {
        chatRepo.clearHistory()
    }

    override fun onCleared() {
        voiceRecognizer.release()
        speechManager.release()
        super.onCleared()
    }
}
