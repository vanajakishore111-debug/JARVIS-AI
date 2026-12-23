# JARVIS Personal Voice Assistant

A hands-free, bilingual (**English & Tamil**) personal voice assistant and study companion built with React 19, Vite, Tailwind CSS, Express, and the `@google/genai` server-side SDK.

> **Important:** This package is a **full-stack web application** that runs in desktop and mobile browsers (Windows PC, macOS, Linux, and Android Chrome/Edge over HTTPS or `localhost`). It is **not** an installable Android `.apk` file.

## Included Features

- **Hands-Free Voice Activation**: Continuous microphone listening with `"Hey JARVIS"`, `"Hello JARVIS"`, and Tamil wake phrases (`"ஹலோ ஜார்விஸ்"` / `"வணக்கம் ஜார்விஸ்"`), plus a 30-second follow-up window and automatic end-of-speech detection.
- **Speaker Verification & Voice Enrollment**: Record 3–5 consent-based English/Tamil voice samples stored encrypted locally in IndexedDB (AES-GCM). Uses on-device FFT, 26-band Mel filterbank, 20 MFCCs, and autocorrelation F0 pitch tracking to gate private actions. *(Convenience security layer, not infallible biometric security.)*
- **PIN Fallback & Personal Vault**: PBKDF2-SHA256 salted owner PIN fallback (with lockout protection) guarding encrypted personal notes, reminders, goals, and voice-sample deletion/re-enrollment.
- **Bilingual Speech Output**: Automatic spoken answers via server-side Gemini TTS (`gemini-3.8-flash-lite-tts`, voice `Charon`) with immediate fallback to browser male English/Tamil speech synthesis, **Replay Voice**, and an inline **Tap to Play** button if autoplay is blocked.
- **AI Chat & Maths / Science / English Study Assistant**: Step-by-step Maths derivations with natural spoken phrasing, Science and English explanations, summaries, interactive flashcards, and quizzes in English or Tamil.
- **Microphone Status Indicator**: Live `Mic: Listening / Verifying / Ready / Locked` indicator and clear verification-availability status on the holographic HUD.

## Project Structure

- `server.ts` — Express server serving Vite (dev) or `dist/` (production) and secure `/api/*` proxy routes (`/api/health`, `/api/chat`, `/api/study`, `/api/tts`, `/api/transcribe`).
- `index.html` — App entry point and fonts (`Chakra Petch`, `Plus Jakarta Sans`, `Noto Sans Tamil`, `IBM Plex Mono`).
- `src/App.tsx` — Main JARVIS HUD, continuous voice loop, state machine, auto-speech queue, and navigation.
- `src/components/` — `VoiceVisualizer`, `ChatPanel`, `StudyAssistantPanel`, `VaultPanel`, `VoiceEnrollmentPanel`, and `PinModal`.
- `src/lib/` — `audioEngine.ts` (DSP/MFCC speaker verification & ring buffer), `speechEngine.ts` (dual-engine TTS + math verbalizer + LRU cache), and `secureStore.ts` (IndexedDB AES-GCM vault + PBKDF2 PIN).
- `src/types.ts`, `src/index.css`, `src/main.tsx` — Shared types, theme tokens, and React entry point.
- `.env.example` — Environment variable template (no secrets included).
- `package.json`, `tsconfig.json`, `vite.config.ts`, `metadata.json` — Configuration and dependencies.

## Secure API Key Configuration

**Never commit or hardcode API keys in source files.** All Gemini calls run strictly on the backend (`server.ts`) using an environment variable:

1. Copy `.env.example` to a new file named `.env` in the project root:
   - **Windows PowerShell**: `Copy-Item .env.example .env`
   - **Windows CMD**: `copy .env.example .env`
   - **macOS / Linux**: `cp .env.example .env`
2. Open `.env` and set your own Gemini API key:
   ```env
   GEMINI_API_KEY="your_actual_gemini_api_key_here"
   APP_URL="http://localhost:3000"
   ```
3. `.gitignore` already ignores `.env*` (except `.env.example`), so your secret key is excluded from version control and exports.

## Quick Setup — Windows PC

1. Install **Node.js 20+** (Node 22 LTS recommended) from `https://nodejs.org/`.
2. Unzip the project folder and open a terminal (PowerShell or Command Prompt) inside it.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Create `.env` from `.env.example` and add your `GEMINI_API_KEY` (see above).
5. Start the app:
   ```bash
   npm run dev
   ```
6. Open **`http://localhost:3000`** in **Google Chrome** or **Microsoft Edge**, and allow **Microphone** permission when prompted.

### Production Build

```bash
npm run build
```

Then start the production server (serves the compiled `dist/` bundle plus `/api/*`):

- **Windows PowerShell**:
  ```powershell
  $env:NODE_ENV="production"
  npx tsx server.ts
  ```
- **macOS / Linux**:
  ```bash
  NODE_ENV=production npx tsx server.ts
  ```
- *(Optional on Node 22.6+)*: `npm start` runs `node server.ts`.

## Running on Android Browsers

- Android Chrome/Edge **blocks microphone access on plain `http://` LAN IP addresses** (for security, `getUserMedia` and SpeechRecognition require **`https://`** or `localhost`).
- To use JARVIS on an Android phone with live voice:
  1. Deploy the app to an HTTPS host (such as Cloud Run, Render, Railway, or your own HTTPS server) with `GEMINI_API_KEY` set in the host's Environment Variables / Secrets panel.
  2. Open the `https://` URL in **Chrome for Android** and allow Microphone permission.
  3. *(For Tamil fallback voice when cloud TTS is rate-limited)*: ensure a Tamil voice pack is installed in your Android/Windows text-to-speech settings.

## Browser Compatibility Notes

- **Continuous hands-free listening (`SpeechRecognition`)** works best in **Google Chrome** and **Microsoft Edge**.
- If a browser does not support Web Speech Recognition, the app displays a clear notice and keeps typed Q&A, Study Assistant, and Vault features working.
- If a browser blocks automatic audio playback, use the inline **Tap to Play** button or **Replay Voice**.
