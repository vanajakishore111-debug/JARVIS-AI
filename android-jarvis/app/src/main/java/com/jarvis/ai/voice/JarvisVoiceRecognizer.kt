package com.jarvis.ai.voice

import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/**
 * Native Android SpeechRecognizer wrapper supporting Tamil (ta-IN) and English (en-IN),
 * live partial transcripts, RMS energy level updates for the arc visualizer, and safe lifecycle cleanup.
 */
class JarvisVoiceRecognizer(
    private val context: Context,
    private val onFinalTranscript: (String) -> Unit,
    private val onErrorMessage: (String, Boolean) -> Unit
) {
    private val mainHandler = Handler(Looper.getMainLooper())
    private var recognizer: SpeechRecognizer? = null

    private val _isListening = MutableStateFlow(false)
    val isListening: StateFlow<Boolean> = _isListening.asStateFlow()

    private val _partialText = MutableStateFlow("")
    val partialText: StateFlow<String> = _partialText.asStateFlow()

    private val _rmsLevel = MutableStateFlow(0f)
    val rmsLevel: StateFlow<Float> = _rmsLevel.asStateFlow()

    fun isAvailable(): Boolean = SpeechRecognizer.isRecognitionAvailable(context)

    fun startListening(languageTag: String) {
        mainHandler.post {
            if (!isAvailable()) {
                onErrorMessage("Speech recognition is unavailable on this device.", false)
                return@post
            }

            if (recognizer == null) {
                recognizer = SpeechRecognizer.createSpeechRecognizer(context.applicationContext).apply {
                    setRecognitionListener(listener)
                }
            }

            val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE, languageTag)
                putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, languageTag)
                putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
                putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 1)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS, 1400L)
                putExtra(RecognizerIntent.EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS, 1100L)
            }

            _partialText.value = ""
            _isListening.value = true
            runCatching {
                recognizer?.startListening(intent)
            }.onFailure {
                _isListening.value = false
                _rmsLevel.value = 0f
                onErrorMessage("Could not start microphone listener.", false)
            }
        }
    }

    fun stopListening() {
        mainHandler.post {
            _isListening.value = false
            _rmsLevel.value = 0f
            runCatching { recognizer?.stopListening() }
        }
    }

    fun cancel() {
        mainHandler.post {
            _isListening.value = false
            _partialText.value = ""
            _rmsLevel.value = 0f
            runCatching { recognizer?.cancel() }
        }
    }

    fun release() {
        mainHandler.post {
            _isListening.value = false
            _partialText.value = ""
            _rmsLevel.value = 0f
            runCatching { recognizer?.destroy() }
            recognizer = null
        }
    }

    private val listener = object : RecognitionListener {
        override fun onReadyForSpeech(params: Bundle?) {
            _isListening.value = true
        }

        override fun onBeginningOfSpeech() {
            _isListening.value = true
        }

        override fun onRmsChanged(rmsdB: Float) {
            // Normalize typical SpeechRecognizer range (-2dB .. 10dB) into 0f .. 1f
            val normalized = ((rmsdB + 2f) / 12f).coerceIn(0f, 1f)
            _rmsLevel.value = normalized
        }

        override fun onBufferReceived(buffer: ByteArray?) = Unit

        override fun onEndOfSpeech() {
            _isListening.value = false
            _rmsLevel.value = 0f
        }

        override fun onError(error: Int) {
            _isListening.value = false
            _rmsLevel.value = 0f
            val (message, isSilentRetryable) = when (error) {
                SpeechRecognizer.ERROR_NO_MATCH -> "Didn't catch that. Tap or speak again." to true
                SpeechRecognizer.ERROR_SPEECH_TIMEOUT -> "No speech detected." to true
                SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS -> "Microphone permission is required for voice input." to false
                SpeechRecognizer.ERROR_NETWORK, SpeechRecognizer.ERROR_NETWORK_TIMEOUT ->
                    "Voice recognition network error. Check your connection." to false
                SpeechRecognizer.ERROR_AUDIO -> "Audio recording error. Close other apps using the mic." to false
                SpeechRecognizer.ERROR_RECOGNIZER_BUSY -> "Voice engine is busy. Retrying..." to true
                SpeechRecognizer.ERROR_CLIENT -> "" to true
                else -> "Voice recognition unavailable (code $error)." to false
            }
            if (message.isNotBlank()) {
                onErrorMessage(message, isSilentRetryable)
            }
        }

        override fun onResults(results: Bundle?) {
            _isListening.value = false
            _rmsLevel.value = 0f
            val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            val transcript = matches?.firstOrNull()?.trim().orEmpty()
            _partialText.value = ""
            if (transcript.isNotEmpty()) {
                onFinalTranscript(transcript)
            }
        }

        override fun onPartialResults(partialResults: Bundle?) {
            val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
            val partial = matches?.firstOrNull()?.trim().orEmpty()
            if (partial.isNotEmpty()) {
                _partialText.value = partial
            }
        }

        override fun onEvent(eventType: Int, params: Bundle?) = Unit
    }
}
