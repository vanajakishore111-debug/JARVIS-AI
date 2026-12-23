package com.jarvis.ai.data.remote

import com.jarvis.ai.data.model.ChatMessageItem
import com.jarvis.ai.data.model.ChatReplyPayload
import com.jarvis.ai.data.model.ConnectionMode
import com.jarvis.ai.data.model.DifficultyLevel
import com.jarvis.ai.data.model.StudyMode
import com.jarvis.ai.data.model.StudyResult
import com.jarvis.ai.data.model.TtsAudioResult
import com.jarvis.ai.data.model.UserSettings
import com.jarvis.ai.data.util.JarvisTextUtils
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonArray
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.put
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import java.io.IOException
import java.util.concurrent.TimeUnit

class JarvisApiException(message: String) : IOException(message)

/**
 * Dual-mode Gemini client supporting:
 * 1) Recommended Backend Proxy Mode (calls your deployed server.ts /api/chat, /api/study, /api/tts)
 * 2) Optional Direct Gemini API Mode (uses BuildConfig or Keystore-encrypted API key via x-goog-api-key header)
 */
class JarvisApiClient(
    private val json: Json = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }
) {
    private val jsonMediaType = "application/json; charset=utf-8".toMediaType()

    private val client: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(45, TimeUnit.SECONDS)
        .writeTimeout(20, TimeUnit.SECONDS)
        .build()

    private companion object {
        const val GEMINI_INTERACTIONS_URL = "https://generativelanguage.googleapis.com/v1beta/interactions"
        const val DEFAULT_TEXT_MODEL = "gemini-helium"
    }

    suspend fun sendChat(
        message: String,
        history: List<ChatMessageItem>,
        settings: UserSettings,
        apiKeyProvider: () -> String
    ): ChatReplyPayload = withContext(Dispatchers.IO) {
        val cleanMsg = message.trim()
        if (cleanMsg.isEmpty()) throw JarvisApiException("Please enter or speak a message.")

        when (settings.connectionMode) {
            ConnectionMode.BACKEND_PROXY -> sendChatViaProxy(cleanMsg, history, settings)
            ConnectionMode.DIRECT_API -> sendChatDirect(cleanMsg, history, settings, apiKeyProvider())
        }
    }

    suspend fun generateStudy(
        topic: String,
        mode: StudyMode,
        studyLang: String,
        level: DifficultyLevel,
        settings: UserSettings,
        apiKeyProvider: () -> String
    ): StudyResult = withContext(Dispatchers.IO) {
        val cleanTopic = topic.trim()
        if (cleanTopic.isEmpty()) throw JarvisApiException("Please enter a study topic or question.")

        when (settings.connectionMode) {
            ConnectionMode.BACKEND_PROXY -> generateStudyViaProxy(cleanTopic, mode, studyLang, level, settings)
            ConnectionMode.DIRECT_API -> generateStudyDirect(cleanTopic, mode, studyLang, level, apiKeyProvider())
        }
    }

    suspend fun fetchProxyTts(
        text: String,
        language: String,
        settings: UserSettings
    ): TtsAudioResult? = withContext(Dispatchers.IO) {
        if (settings.connectionMode != ConnectionMode.BACKEND_PROXY) return@withContext null
        val baseUrl = settings.backendUrl.trim().trimEnd('/')
        if (!JarvisTextUtils.isValidHttpsUrl(baseUrl)) return@withContext null

        val payload = buildJsonObject {
            put("text", text.take(1400))
            put("language", language)
        }
        val request = Request.Builder()
            .url("$baseUrl/api/tts")
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()

        return@withContext runCatching {
            client.newCall(request).execute().use { response ->
                if (!response.isSuccessful) return@use null
                val body = response.body?.string().orEmpty()
                if (body.isBlank()) return@use null
                val parsed = json.decodeFromString<TtsAudioResult>(body)
                parsed.takeIf { it.audioBase64.isNotBlank() }
            }
        }.getOrNull()
    }

    private fun sendChatViaProxy(
        message: String,
        history: List<ChatMessageItem>,
        settings: UserSettings
    ): ChatReplyPayload {
        val baseUrl = requireValidBackendUrl(settings.backendUrl)
        val historyJson = buildJsonArray {
            history.takeLast(10).forEach { item ->
                add(
                    buildJsonObject {
                        put("role", if (item.role == "user") "user" else "assistant")
                        put("text", item.text.take(2000))
                    }
                )
            }
        }
        val bodyJson = buildJsonObject {
            put("message", message.take(3000))
            put("language", settings.languageMode.code)
            put("history", historyJson)
            put("verified", false)
            put("ownerName", JarvisTextUtils.resolveOwnerName(settings.ownerName))
        }

        val request = Request.Builder()
            .url("$baseUrl/api/chat")
            .post(bodyJson.toString().toRequestBody(jsonMediaType))
            .build()

        val rawResponse = executeRequest(request)
        val parsed = runCatching {
            json.decodeFromString<ChatReplyPayload>(rawResponse)
        }.getOrElse {
            throw JarvisApiException("Unexpected response format from JARVIS server.")
        }

        if (parsed.reply.isBlank()) {
            throw JarvisApiException("JARVIS returned an empty response. Please try again.")
        }
        val resolvedLang = if (JarvisTextUtils.containsTamil(parsed.reply)) "ta-IN" else "en-US"
        return parsed.copy(
            reply = parsed.reply.trim(),
            spokenText = parsed.spokenText?.takeIf { it.isNotBlank() } ?: parsed.reply.trim(),
            speechLang = resolvedLang
        )
    }

    private fun generateStudyViaProxy(
        topic: String,
        mode: StudyMode,
        studyLang: String,
        level: DifficultyLevel,
        settings: UserSettings
    ): StudyResult {
        val baseUrl = requireValidBackendUrl(settings.backendUrl)
        val bodyJson = buildJsonObject {
            put("topic", topic.take(1200))
            put("mode", mode.id)
            put("language", studyLang)
            put("detailLevel", level.id)
        }
        val request = Request.Builder()
            .url("$baseUrl/api/study")
            .post(bodyJson.toString().toRequestBody(jsonMediaType))
            .build()

        val rawResponse = executeRequest(request)
        return runCatching {
            json.decodeFromString<StudyResult>(rawResponse)
        }.getOrElse {
            throw JarvisApiException("Could not parse study response from server.")
        }
    }

    private fun sendChatDirect(
        message: String,
        history: List<ChatMessageItem>,
        settings: UserSettings,
        apiKey: String
    ): ChatReplyPayload {
        if (apiKey.isBlank()) {
            throw JarvisApiException(
                "No Gemini API key configured. Add a Backend Server URL or save a local key in Settings."
            )
        }
        val safeOwner = JarvisTextUtils.resolveOwnerName(settings.ownerName)
        val replyLang = JarvisTextUtils.detectReplyLanguage(message, settings.languageMode)
        val thinkingLevel = when {
            JarvisTextUtils.isMathOrStemRequest(message) -> "medium"
            JarvisTextUtils.isQuickCasualRequest(message) -> "minimal"
            else -> "low"
        }

        val systemInstruction = buildString {
            appendLine("You are JARVIS, a calm, articulate, bilingual (English and Tamil) personal voice assistant and study partner for $safeOwner.")
            appendLine("Language rule: If the user speaks Tamil, writes Tamil script, OR asks for an answer 'in Tamil' / 'தமிழில்', respond completely in clear, natural Tamil. Otherwise respond in crisp, natural English.")
            appendLine("Maths accuracy rule: Whenever the user asks a Maths or numerical Science problem, carefully verify every calculation step by step. Present clear numbered steps on separate lines (Step 1: ..., Step 2: ..., Final Answer: ...).")
            appendLine("General rule: Give accurate, helpful, concise answers (2 to 5 sentences for casual queries, full explanation for Maths/Science/English).")
            appendLine("Never repeat greetings like 'Hi $safeOwner' on every turn—only greet if the user greets you.")
            appendLine("Avoid raw markdown symbols like **, ##, or backticks so text-to-speech reads cleanly.")
            appendLine("Return valid JSON matching the schema with: reply, spokenText, and speechLang ('ta-IN' or 'en-US').")
        }

        val recentLines = history.takeLast(10).joinToString("\n") { msg ->
            "${if (msg.role == "user") "User" else "JARVIS"}: ${msg.text.take(1500)}"
        }
        val userPrompt = buildString {
            if (recentLines.isNotBlank()) {
                appendLine("Recent conversation:")
                appendLine(recentLines)
                appendLine()
            }
            appendLine("Language preference: ${settings.languageMode.code} (default reply language: $replyLang)")
            append("Current request: ${message.take(3000)}")
        }

        val schema = buildJsonObject {
            put("type", "object")
            put("properties", buildJsonObject {
                put("reply", buildJsonObject { put("type", "string") })
                put("spokenText", buildJsonObject { put("type", "string") })
                put("speechLang", buildJsonObject {
                    put("type", "string")
                    put("enum", buildJsonArray {
                        add(JsonPrimitive("en-US"))
                        add(JsonPrimitive("ta-IN"))
                    })
                })
            })
            put("required", buildJsonArray {
                add(JsonPrimitive("reply"))
                add(JsonPrimitive("speechLang"))
            })
        }

        val payload = buildJsonObject {
            put("model", DEFAULT_TEXT_MODEL)
            put("system_instruction", systemInstruction)
            put("input", userPrompt)
            put("store", false)
            put("generation_config", buildJsonObject {
                put("thinking_level", thinkingLevel)
            })
            put("response_format", buildJsonObject {
                put("type", "text")
                put("mime_type", "application/json")
                put("schema", schema)
            })
        }

        val request = Request.Builder()
            .url(GEMINI_INTERACTIONS_URL)
            .header("x-goog-api-key", apiKey)
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()

        val rawResponse = executeRequest(request)
        val outputText = extractOutputText(rawResponse)
        if (outputText.isBlank()) {
            throw JarvisApiException("Gemini returned an empty answer. Please try again.")
        }

        val jsonCandidate = JarvisTextUtils.extractJsonObject(outputText)
        val parsed = runCatching {
            json.decodeFromString<ChatReplyPayload>(jsonCandidate)
        }.getOrElse {
            ChatReplyPayload(reply = outputText.trim(), spokenText = outputText.trim(), speechLang = replyLang)
        }

        val finalReply = parsed.reply.trim().ifEmpty { outputText.trim() }
        val resolvedLang = if (JarvisTextUtils.containsTamil(finalReply)) "ta-IN" else "en-US"
        return ChatReplyPayload(
            reply = finalReply,
            spokenText = parsed.spokenText?.takeIf { it.isNotBlank() } ?: finalReply,
            speechLang = resolvedLang
        )
    }

    private fun generateStudyDirect(
        topic: String,
        mode: StudyMode,
        studyLang: String,
        level: DifficultyLevel,
        apiKey: String
    ): StudyResult {
        if (apiKey.isBlank()) {
            throw JarvisApiException(
                "No Gemini API key configured. Add a Backend Server URL or save a local key in Settings."
            )
        }
        val langHint = if (studyLang == "ta-IN") {
            "Tamil (clear educational Tamil with key English technical terms in parentheses when helpful)"
        } else {
            "English"
        }

        val systemInstruction = buildString {
            appendLine("You are JARVIS Study Assistant helping a student learn Maths, Science, English, and general subjects accurately at the ${level.id} level.")
            appendLine("Write all content in $langHint.")
            appendLine("Mode: ${mode.id}.")
            appendLine("Maths accuracy rule: Verify every calculation step by step and show clear numbered worked steps and the final answer.")
            when (mode) {
                StudyMode.FLASHCARDS -> appendLine("Create 5 crisp study flashcards with question, answer, and short optional hint.")
                StudyMode.QUIZ -> appendLine("Create 4 multiple-choice questions with exactly 4 options each, 0-based correctIndex, and concise explanation.")
                StudyMode.SUMMARY -> appendLine("Provide a tight summary paragraph in explanation and 5 core takeaways in keyPoints.")
                StudyMode.EXPLAIN -> appendLine("Provide a clear explanation, 4-5 keyPoints, and one real-world analogy or worked example.")
            }
            appendLine("Include a 1-2 sentence spokenIntro suitable for text-to-speech with no markdown symbols.")
            appendLine("Return strict JSON matching the schema.")
        }

        val schema = buildStudySchema(mode)
        val payload = buildJsonObject {
            put("model", DEFAULT_TEXT_MODEL)
            put("system_instruction", systemInstruction)
            put("input", "Topic: ${topic.take(1200)}")
            put("store", false)
            put("generation_config", buildJsonObject {
                put("thinking_level", "medium")
            })
            put("response_format", buildJsonObject {
                put("type", "text")
                put("mime_type", "application/json")
                put("schema", schema)
            })
        }

        val request = Request.Builder()
            .url(GEMINI_INTERACTIONS_URL)
            .header("x-goog-api-key", apiKey)
            .post(payload.toString().toRequestBody(jsonMediaType))
            .build()

        val rawResponse = executeRequest(request)
        val outputText = extractOutputText(rawResponse)
        val jsonCandidate = JarvisTextUtils.extractJsonObject(outputText)

        val parsed = runCatching {
            json.decodeFromString<StudyResult>(jsonCandidate)
        }.getOrElse {
            StudyResult(
                mode = mode.id,
                title = topic,
                spokenIntro = outputText.take(220),
                speechLang = studyLang,
                explanation = outputText,
                keyPoints = emptyList()
            )
        }
        return parsed.copy(
            mode = mode.id,
            speechLang = if (studyLang == "ta-IN") "ta-IN" else "en-US"
        )
    }

    private fun buildStudySchema(mode: StudyMode): JsonObject = when (mode) {
        StudyMode.FLASHCARDS -> buildJsonObject {
            put("type", "object")
            put("properties", buildJsonObject {
                put("title", buildJsonObject { put("type", "string") })
                put("spokenIntro", buildJsonObject { put("type", "string") })
                put("flashcards", buildJsonObject {
                    put("type", "array")
                    put("items", buildJsonObject {
                        put("type", "object")
                        put("properties", buildJsonObject {
                            put("question", buildJsonObject { put("type", "string") })
                            put("answer", buildJsonObject { put("type", "string") })
                            put("hint", buildJsonObject { put("type", "string") })
                        })
                        put("required", buildJsonArray {
                            add(JsonPrimitive("question"))
                            add(JsonPrimitive("answer"))
                        })
                    })
                })
            })
            put("required", buildJsonArray {
                add(JsonPrimitive("title"))
                add(JsonPrimitive("spokenIntro"))
                add(JsonPrimitive("flashcards"))
            })
        }

        StudyMode.QUIZ -> buildJsonObject {
            put("type", "object")
            put("properties", buildJsonObject {
                put("title", buildJsonObject { put("type", "string") })
                put("spokenIntro", buildJsonObject { put("type", "string") })
                put("quiz", buildJsonObject {
                    put("type", "array")
                    put("items", buildJsonObject {
                        put("type", "object")
                        put("properties", buildJsonObject {
                            put("question", buildJsonObject { put("type", "string") })
                            put("options", buildJsonObject {
                                put("type", "array")
                                put("items", buildJsonObject { put("type", "string") })
                            })
                            put("correctIndex", buildJsonObject { put("type", "integer") })
                            put("explanation", buildJsonObject { put("type", "string") })
                        })
                        put("required", buildJsonArray {
                            add(JsonPrimitive("question"))
                            add(JsonPrimitive("options"))
                            add(JsonPrimitive("correctIndex"))
                            add(JsonPrimitive("explanation"))
                        })
                    })
                })
            })
            put("required", buildJsonArray {
                add(JsonPrimitive("title"))
                add(JsonPrimitive("spokenIntro"))
                add(JsonPrimitive("quiz"))
            })
        }

        StudyMode.EXPLAIN, StudyMode.SUMMARY -> buildJsonObject {
            put("type", "object")
            put("properties", buildJsonObject {
                put("title", buildJsonObject { put("type", "string") })
                put("spokenIntro", buildJsonObject { put("type", "string") })
                put("explanation", buildJsonObject { put("type", "string") })
                put("keyPoints", buildJsonObject {
                    put("type", "array")
                    put("items", buildJsonObject { put("type", "string") })
                })
                put("example", buildJsonObject { put("type", "string") })
            })
            put("required", buildJsonArray {
                add(JsonPrimitive("title"))
                add(JsonPrimitive("spokenIntro"))
                add(JsonPrimitive("explanation"))
                add(JsonPrimitive("keyPoints"))
            })
        }
    }

    private fun extractOutputText(rawJson: String): String {
        return runCatching {
            val root = json.parseToJsonElement(rawJson).jsonObject
            val direct = root["output_text"]?.jsonPrimitive?.content
            if (!direct.isNullOrBlank()) return@runCatching direct

            val steps = root["steps"] as? JsonArray ?: return@runCatching ""
            val collected = StringBuilder()
            for (stepEl in steps) {
                val step = stepEl as? JsonObject ?: continue
                if (step["type"]?.jsonPrimitive?.content == "model_output") {
                    val content = step["content"] as? JsonArray ?: continue
                    for (part in content) {
                        val partObj = part as? JsonObject ?: continue
                        if (partObj["type"]?.jsonPrimitive?.content == "text") {
                            collected.append(partObj["text"]?.jsonPrimitive?.content.orEmpty())
                        }
                    }
                }
            }
            collected.toString()
        }.getOrDefault("")
    }

    private fun requireValidBackendUrl(rawUrl: String): String {
        val cleaned = rawUrl.trim().trimEnd('/')
        if (cleaned.isEmpty()) {
            throw JarvisApiException(
                "No Backend Server URL set. Open Settings to configure your HTTPS server or switch to Direct API mode."
            )
        }
        if (!JarvisTextUtils.isValidHttpsUrl(cleaned)) {
            throw JarvisApiException("Backend Server URL must start with https:// for secure connections.")
        }
        return cleaned
    }

    private fun executeRequest(request: Request): String {
        try {
            client.newCall(request).execute().use { response ->
                val body = response.body?.string().orEmpty()
                if (!response.isSuccessful) {
                    val serverError = runCatching {
                        val obj = json.parseToJsonElement(body).jsonObject
                        obj["error"]?.let { errEl ->
                            if (errEl is JsonObject) {
                                errEl["message"]?.jsonPrimitive?.content
                            } else {
                                errEl.jsonPrimitive.content
                            }
                        }
                    }.getOrNull()

                    val friendly = when (response.code) {
                        401, 403 -> "API key is missing or unauthorized. Check Settings or local.properties."
                        404 -> "AI endpoint or model ($DEFAULT_TEXT_MODEL) was not found."
                        429 -> "Quota exceeded. Please wait a moment and try again."
                        else -> serverError?.take(220) ?: "Request failed (HTTP ${response.code})."
                    }
                    throw JarvisApiException(friendly)
                }
                return body
            }
        } catch (e: JarvisApiException) {
            throw e
        } catch (_: IOException) {
            throw JarvisApiException("Network error. Check your internet connection and try again.")
        }
    }
}
