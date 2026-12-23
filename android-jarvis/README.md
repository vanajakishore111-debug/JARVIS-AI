# JARVIS AI — Native Android App (Kotlin + Jetpack Compose)

A 100% native Android application built with **Kotlin**, **Jetpack Compose**, **Material 3**, **Room**, **DataStore**, **Android Keystore (`EncryptedSharedPreferences`)**, native **Android `SpeechRecognizer`**, and native **`TextToSpeech`** — no WebView.

> **Build Notice:** This AI Studio container runs Node.js/Web only and does **not** include the JDK, Gradle, or Android SDK, so no `.apk` file has been compiled inside AI Studio. You can build and install the real APK in minutes using **Android Studio** or the included **GitHub Actions workflow**.

## Features

- **Iron Man-inspired HUD**: Pure black (`#000000`) & electric-blue (`#00D4FF`) Material 3 interface with a 60fps Jetpack Compose `Canvas` Arc Reactor voice visualizer reacting live to mic RMS and speech pulse.
- **Gemini AI Chat**: Bilingual English & தமிழ் answers with step-by-step Maths solutions and clean spoken phrasing.
- **Natural Voice I/O**: Native `SpeechRecognizer` (`en-IN` / `ta-IN`) with live partial transcript, `"Hey JARVIS"` / `"வணக்கம் ஜார்விஸ்"` greeting (`"Hi Harish! I am JARVIS. How can I help you?"`), automatic male voice selection in `TextToSpeech`, math symbol verbalization, **Replay Voice**, and optional server `/api/tts` WAV playback.
- **Study Assistant**: Explain, Summary, interactive tap-to-flip Flashcards, and graded Quiz modes for Maths, Science, and English in both English and தமிழ் with **Read Aloud**.
- **Persistent Chat History**: Saved locally on-device with **Room (SQLite)** with copy, replay, and clear confirmation.
- **Settings & Secure API Handling**:
  - **Recommended — Backend Server Mode**: Connects over HTTPS to your deployed Express server (`/api/chat`, `/api/study`, `/api/tts` from the root project's `server.ts`) so your Gemini API key never ships in the APK.
  - **Optional — Local Key Mode**: Reads `GEMINI_API_KEY` from gitignored `local.properties` (`BuildConfig`) **or** saves a personal key strictly inside Android Keystore-backed `EncryptedSharedPreferences` (`allowBackup="false"` and backup rules exclude secrets).
  - API keys are passed exclusively in the `x-goog-api-key` HTTP header (never in URLs or logs), and HTTPS is enforced by `network_security_config.xml`.

## Option 1: Build APK in Android Studio (Windows / macOS / Linux)

1. Open **Android Studio** (Ladybug / Meerkat or newer).
2. Choose **File > Open** and select this `android-jarvis` folder.
3. Let Gradle sync (it downloads dependencies automatically).
4. Optional for local personal testing: copy `local.properties.example` to `local.properties` and set `JARVIS_BACKEND_URL` (recommended) or `GEMINI_API_KEY`.
5. Click **Build > Build Bundle(s) / APK(s) > Build APK(s)** (or press **Run** to install straight onto your Android phone via USB debugging).
6. For crisp Tamil spoken replies on your phone, enable the **Tamil (India)** voice pack in **Android Settings > System > Languages > Text-to-speech output**.

## Option 2: Build APK Automatically on GitHub Actions

1. Push the contents of `android-jarvis/` to a GitHub repository.
2. Open the **Actions** tab and run **Build JARVIS AI Android APK** (or push to `main`).
3. When the workflow succeeds, download the **`jarvis-ai-debug-apk`** artifact containing `app-debug.apk` and install it on your Android phone.
4. Optionally add `JARVIS_BACKEND_URL` (as a repository Variable) or `GEMINI_API_KEY` (as a repository Secret) so the build pre-configures your connection without ever committing secrets to Git.

## Project Structure

- `app/src/main/java/com/jarvis/ai/MainActivity.kt` — Compose navigation shell & runtime mic permission flow
- `app/src/main/java/com/jarvis/ai/data/model/JarvisModels.kt` — Domain models & serializable DTOs
- `app/src/main/java/com/jarvis/ai/data/util/JarvisTextUtils.kt` — Language detection, wake phrases, math speech cleaner
- `app/src/main/java/com/jarvis/ai/data/local/ChatDatabase.kt` — Room SQLite chat history storage
- `app/src/main/java/com/jarvis/ai/data/local/SettingsStore.kt` — DataStore preferences + Android Keystore `EncryptedSharedPreferences`
- `app/src/main/java/com/jarvis/ai/data/remote/JarvisApiClient.kt` — OkHttp dual-mode Gemini API client
- `app/src/main/java/com/jarvis/ai/voice/JarvisVoiceRecognizer.kt` — Native Android `SpeechRecognizer` wrapper
- `app/src/main/java/com/jarvis/ai/voice/JarvisSpeechManager.kt` — Dual-engine `MediaPlayer` + male EN/TA `TextToSpeech`
- `app/src/main/java/com/jarvis/ai/ui/components/ArcReactorVisualizer.kt` — Native 60fps Canvas arc reactor HUD
- `app/src/main/java/com/jarvis/ai/ui/screens/` — `AssistantScreen`, `ChatHistoryScreen`, `StudyScreen`, `SettingsScreen`
- `app/src/test/java/com/jarvis/ai/JarvisTextUtilsTest.kt` — JUnit 4 unit tests
- `.github/workflows/android-build.yml` — Automated Gradle unit test & debug APK build pipeline
