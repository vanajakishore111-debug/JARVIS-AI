package com.jarvis.ai.voice

import android.content.Context
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import android.speech.tts.Voice
import android.util.Base64
import com.jarvis.ai.data.util.JarvisTextUtils
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.io.File
import java.util.Locale
import java.util.UUID

/**
 * Dual-engine native Android speech manager:
 * - Primary for Backend Proxy mode: plays server-synthesized Gemini WAV audio via MediaPlayer.
 * - Default & reliable fallback: native Android TextToSpeech selecting a natural male voice
 *   for English or Tamil (ta-IN) with clean math symbol verbalization and utterance deduplication.
 */
class JarvisSpeechManager(
    private val context: Context,
    private val onSpeakingFinished: () -> Unit = {}
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var tts: TextToSpeech? = null
    private var ttsReady = false
    private var mediaPlayer: MediaPlayer? = null
    private var tempAudioFile: File? = null
    private var lastUtteranceId: String? = null
    private var pulseRunnable: Runnable? = null

    private val _isSpeaking = MutableStateFlow(false)
    val isSpeaking: StateFlow<Boolean> = _isSpeaking.asStateFlow()

    private val _activeLanguage = MutableStateFlow("en-US")
    val activeLanguage: StateFlow<String> = _activeLanguage.asStateFlow()

    private val _speechPulse = MutableStateFlow(0f)
    val speechPulse: StateFlow<Float> = _speechPulse.asStateFlow()

    private val _ttsError = MutableStateFlow<String?>(null)
    val ttsError: StateFlow<String?> = _ttsError.asStateFlow()

    private val enMaleHints = listOf(
        "en-gb-x-rjs", "en-gb-x-gbd", "en-us-x-iol", "en-us-x-tpd",
        "en-in-x-enc", "male", "daniel", "guy", "rishi", "oliver", "david"
    )
    private val taMaleHints = listOf("valluvar", "male", "ta-in-x-tad", "ta-in-x-tac")

    init {
        initTts()
    }

    private fun initTts() {
        tts = TextToSpeech(context.applicationContext) { status ->
            ttsReady = status == TextToSpeech.SUCCESS
            if (ttsReady) {
                tts?.setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
                    override fun onStart(utteranceId: String?) {
                        mainHandler.post {
                            _isSpeaking.value = true
                            _ttsError.value = null
                            startPulseLoop()
                        }
                    }

                    override fun onDone(utteranceId: String?) {
                        mainHandler.post {
                            stopPulseLoop()
                            _isSpeaking.value = false
                            onSpeakingFinished()
                        }
                    }

                    @Deprecated("Deprecated in Java")
                    override fun onError(utteranceId: String?) {
                        mainHandler.post {
                            stopPulseLoop()
                            _isSpeaking.value = false
                            _ttsError.value = "Speech playback failed on this device."
                            onSpeakingFinished()
                        }
                    }

                    override fun onError(utteranceId: String?, errorCode: Int) {
                        mainHandler.post {
                            stopPulseLoop()
                            _isSpeaking.value = false
                            _ttsError.value = "Speech playback error (code $errorCode)."
                            onSpeakingFinished()
                        }
                    }
                })
            } else {
                _ttsError.value = "Android Text-to-Speech engine is unavailable."
            }
        }
    }

    /**
     * Plays base64-encoded WAV audio returned by the optional server /api/tts endpoint.
     * Returns false if playback could not start so caller can fall back to native TTS.
     */
    fun playBase64Audio(
        audioBase64: String,
        language: String,
        utteranceId: String,
        force: Boolean = false
    ): Boolean {
        if (!force && utteranceId == lastUtteranceId) return true
        lastUtteranceId = utteranceId

        return runCatching {
            stop()
            val bytes = Base64.decode(audioBase64, Base64.DEFAULT)
            val file = File.createTempFile("jarvis_tts_", ".wav", context.cacheDir)
            file.writeBytes(bytes)
            tempAudioFile = file

            _activeLanguage.value = language
            val player = MediaPlayer().apply {
                setAudioAttributes(
                    AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ASSISTANT)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                )
                setDataSource(file.absolutePath)
                setOnPreparedListener { mp ->
                    _isSpeaking.value = true
                    _ttsError.value = null
                    startPulseLoop()
                    mp.start()
                }
                setOnCompletionListener {
                    stop()
                    onSpeakingFinished()
                }
                setOnErrorListener { _, _, _ ->
                    stop()
                    onSpeakingFinished()
                    true
                }
                prepareAsync()
            }
            mediaPlayer = player
            true
        }.getOrElse {
            false
        }
    }

    fun speak(
        text: String,
        languageHint: String = "en-US",
        rate: Float = 0.98f,
        utteranceId: String = UUID.randomUUID().toString(),
        force: Boolean = false
    ) {
        if (!force && utteranceId == lastUtteranceId) return
        val cleaned = JarvisTextUtils.cleanTextForSpeech(text)
        if (cleaned.isBlank()) return

        lastUtteranceId = utteranceId
        val targetLang = if (JarvisTextUtils.containsTamil(cleaned) || languageHint == "ta-IN") {
            "ta-IN"
        } else {
            "en-US"
        }
        _activeLanguage.value = targetLang

        mainHandler.post {
            stopMediaPlayerOnly()
            val engine = tts
            if (!ttsReady || engine == null) {
                _ttsError.value = "Speech engine is still initializing. Please try again."
                return@post
            }

            val locale = if (targetLang == "ta-IN") {
                Locale("ta", "IN")
            } else {
                Locale.UK
            }

            val langSupport = engine.setLanguage(locale)
            if (targetLang == "en-US" &&
                (langSupport == TextToSpeech.LANG_MISSING_DATA || langSupport == TextToSpeech.LANG_NOT_SUPPORTED)
            ) {
                engine.setLanguage(Locale("en", "IN"))
                engine.setLanguage(Locale.US)
            } else if (targetLang == "ta-IN" &&
                (langSupport == TextToSpeech.LANG_MISSING_DATA || langSupport == TextToSpeech.LANG_NOT_SUPPORTED)
            ) {
                _ttsError.value = "Install the Tamil voice pack in Android Settings > Text-to-Speech for natural Tamil audio."
            }

            selectPreferredMaleVoice(engine, targetLang)?.let { engine.voice = it }
            engine.setSpeechRate(rate.coerceIn(0.7f, 1.35f))
            engine.setPitch(0.95f)

            val params = Bundle().apply {
                putString(TextToSpeech.Engine.KEY_PARAM_UTTERANCE_ID, utteranceId)
            }
            engine.stop()
            engine.speak(cleaned, TextToSpeech.QUEUE_FLUSH, params, utteranceId)
        }
    }

    private fun selectPreferredMaleVoice(engine: TextToSpeech, targetLang: String): Voice? {
        val voices = runCatching { engine.voices }.getOrNull() ?: return null
        val isTamil = targetLang == "ta-IN"
        val matching = voices.filter { v ->
            val lang = v.locale.language.lowercase(Locale.ROOT)
            if (isTamil) lang == "ta" else lang == "en"
        }
        if (matching.isEmpty()) return null
        val hints = if (isTamil) taMaleHints else enMaleHints
        return matching.maxByOrNull { voice ->
            val name = voice.name.lowercase(Locale.ROOT)
            var score = 0
            if (voice.locale.country.equals(if (isTamil) "IN" else "GB", ignoreCase = true)) score += 3
            if (!voice.isNetworkConnectionRequired) score += 2
            val hintIdx = hints.indexOfFirst { name.contains(it) }
            if (hintIdx >= 0) score += (hints.size - hintIdx) + 5
            if (name.contains("female")) score -= 6
            score
        }
    }

    private fun startPulseLoop() {
        stopPulseLoop()
        var tick = 0f
        val runnable = object : Runnable {
            override fun run() {
                if (!_isSpeaking.value) return
                tick += 0.35f
                val wave = 0.45f + 0.35f * kotlin.math.sin(tick.toDouble()).toFloat() +
                    0.18f * kotlin.math.cos((tick * 2.3f).toDouble()).toFloat()
                _speechPulse.value = wave.coerceIn(0.15f, 1f)
                mainHandler.postDelayed(this, 60L)
            }
        }
        pulseRunnable = runnable
        mainHandler.post(runnable)
    }

    private fun stopPulseLoop() {
        pulseRunnable?.let { mainHandler.removeCallbacks(it) }
        pulseRunnable = null
        _speechPulse.value = 0f
    }

    private fun stopMediaPlayerOnly() {
        runCatching {
            mediaPlayer?.stop()
            mediaPlayer?.release()
        }
        mediaPlayer = null
        tempAudioFile?.delete()
        tempAudioFile = null
    }

    fun stop() {
        mainHandler.post {
            stopMediaPlayerOnly()
            runCatching { tts?.stop() }
            stopPulseLoop()
            _isSpeaking.value = false
        }
    }

    fun clearError() {
        _ttsError.value = null
    }

    fun release() {
        stop()
        runCatching { tts?.shutdown() }
        tts = null
        ttsReady = false
    }
}
