package com.jarvis.ai.data.model

import kotlinx.serialization.Serializable

enum class CoreStatus(val label: String) {
    STANDBY("STANDBY"),
    LISTENING("LISTENING"),
    THINKING("THINKING"),
    SPEAKING("SPEAKING")
}

enum class MicState(val label: String) {
    READY("Ready"),
    LISTENING("Listening"),
    SPEAKING("Speaking"),
    PERMISSION_REQUIRED("Mic Needed"),
    UNAVAILABLE("Unavailable")
}

enum class LanguageMode(val code: String, val label: String) {
    AUTO("auto", "Auto (EN / தமிழ்)"),
    EN_IN("en-IN", "English"),
    TA_IN("ta-IN", "தமிழ் (Tamil)")
}

enum class ConnectionMode(val id: String, val label: String) {
    BACKEND_PROXY("proxy", "Backend Server (Recommended)"),
    DIRECT_API("direct", "Direct Gemini API (Local Key)")
}

enum class StudyMode(val id: String, val label: String) {
    EXPLAIN("explain", "Explain"),
    SUMMARY("summary", "Summary"),
    FLASHCARDS("flashcards", "Flashcards"),
    QUIZ("quiz", "Quiz")
}

enum class DifficultyLevel(val id: String, val label: String) {
    BEGINNER("beginner", "Beginner"),
    INTERMEDIATE("intermediate", "Intermediate"),
    ADVANCED("advanced", "Advanced")
}

data class ChatMessageItem(
    val id: String,
    val role: String, // "user" or "assistant"
    val text: String,
    val spokenText: String = text,
    val language: String = "en-US", // "en-US" or "ta-IN"
    val source: String = "text", // "voice" or "text"
    val timestamp: Long = System.currentTimeMillis()
)

data class UserSettings(
    val ownerName: String = "Harish",
    val languageMode: LanguageMode = LanguageMode.AUTO,
    val autoSpeak: Boolean = true,
    val handsFreeWakeWord: Boolean = true,
    val speechRate: Float = 0.98f,
    val connectionMode: ConnectionMode = ConnectionMode.BACKEND_PROXY,
    val backendUrl: String = ""
)

@Serializable
data class ChatReplyPayload(
    val reply: String = "",
    val spokenText: String? = null,
    val speechLang: String = "en-US"
)

@Serializable
data class StudyFlashcard(
    val question: String = "",
    val answer: String = "",
    val hint: String? = null
)

@Serializable
data class StudyQuizQuestion(
    val question: String = "",
    val options: List<String> = emptyList(),
    val correctIndex: Int = 0,
    val explanation: String = ""
)

@Serializable
data class StudyResult(
    val mode: String = "explain",
    val title: String = "",
    val spokenIntro: String = "",
    val speechLang: String = "en-US",
    val explanation: String? = null,
    val keyPoints: List<String>? = null,
    val example: String? = null,
    val flashcards: List<StudyFlashcard>? = null,
    val quiz: List<StudyQuizQuestion>? = null
)

@Serializable
data class TtsAudioResult(
    val audioBase64: String = "",
    val mimeType: String = "audio/wav",
    val language: String = "en-US"
)
