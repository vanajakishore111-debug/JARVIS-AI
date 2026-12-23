export type SpeechLang = "en-US" | "ta-IN";

export type SpeechEngineMode = "gemini-tts" | "browser-tts" | "idle";

export interface SpeechCallbacks {
  onStart?: (mode: SpeechEngineMode, lang: SpeechLang, analyser: AnalyserNode | null) => void;
  onWordPulse?: (strength: number) => void;
  onEnd?: () => void;
  onError?: (message: string, blockedByAutoplay?: boolean) => void;
}

export interface SpeakOptions {
  text: string;
  utteranceId?: string;
  langHint?: SpeechLang;
  preferredLang?: "auto" | "en-IN" | "ta-IN";
  rate?: number;
  force?: boolean;
}

// Valid minimal 46-byte silent WAV used strictly to unlock HTMLAudioElement inside a user gesture
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

// Ordered rankings preferring crisp, natural male voices on Chrome, Edge, macOS, Android, and Windows
const EN_MALE_HINTS = [
  "google uk english male",
  "microsoft guy",
  "microsoft christopher",
  "microsoft eric",
  "microsoft george",
  "microsoft ryan",
  "microsoft prabhat",
  "microsoft ravi",
  "microsoft david",
  "microsoft mark",
  "daniel",
  "oliver",
  "arthur",
  "rishi",
  "aaron",
  "alex",
  "fred",
  "male",
  "man",
];

const EN_FEMALE_HINTS = [
  "female",
  "samantha",
  "victoria",
  "karen",
  "moira",
  "tessa",
  "fiona",
  "zira",
  "aria",
  "jenny",
  "libby",
  "sonia",
  "neerja",
  "heera",
  "google uk english female",
  "google us english",
];

const TA_MALE_HINTS = ["valluvar", "male", "man", "google தமிழ்", "microsoft valluvar"];

export function detectSpeechLanguage(
  text: string,
  preferred?: "auto" | "en-IN" | "ta-IN",
  explicitHint?: SpeechLang
): SpeechLang {
  if (/[\u0B80-\u0BFF]/.test(text)) return "ta-IN";
  if (explicitHint === "ta-IN") return "ta-IN";
  if (preferred === "ta-IN") return "ta-IN";
  return "en-US";
}

export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, " Code block omitted. ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/https?:\/\/\S+/g, "")
    // Verbalize common Maths & Science symbols cleanly before TTS
    .replace(/\^2\b/g, " squared ")
    .replace(/\^3\b/g, " cubed ")
    .replace(/\^\(([^)]+)\)/g, " to the power of $1 ")
    .replace(/\^(\d+)/g, " to the power of $1 ")
    .replace(/²/g, " squared ")
    .replace(/³/g, " cubed ")
    .replace(/√\s*/g, " square root of ")
    .replace(/π/g, " pi ")
    .replace(/°/g, " degrees ")
    .replace(/≤/g, " less than or equal to ")
    .replace(/≥/g, " greater than or equal to ")
    .replace(/≠/g, " not equal to ")
    .replace(/×/g, " times ")
    .replace(/÷/g, " divided by ")
    .replace(/(\d|\w)\s*\*\s*(\d|\w)/g, "$1 times $2")
    .replace(/(\d|\w)\s*\+\s*(\d|\w)/g, "$1 plus $2")
    .replace(/\s*(?:=>|->|→)\s*/g, ", gives ")
    .replace(/\s*=\s*/g, " equals ")
    .replace(/%/g, " percent")
    .replace(/[*#_~>]+/g, " ")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 1400);
}

function splitIntoChunks(text: string, maxLen = 220): string[] {
  if (text.length <= maxLen) return [text];
  const sentences = text.match(/[^.!?\n।]+[.!?\n।]*/g) || [text];
  const chunks: string[] = [];
  let current = "";
  for (const s of sentences) {
    const trimmed = s.trim();
    if (!trimmed) continue;
    if ((current + " " + trimmed).trim().length <= maxLen) {
      current = (current + " " + trimmed).trim();
    } else {
      if (current) chunks.push(current);
      if (trimmed.length <= maxLen) {
        current = trimmed;
      } else {
        // Split very long sentence on commas/spaces
        const words = trimmed.split(" ");
        let part = "";
        for (const w of words) {
          if ((part + " " + w).trim().length <= maxLen) {
            part = (part + " " + w).trim();
          } else {
            if (part) chunks.push(part);
            part = w;
          }
        }
        current = part;
      }
    }
  }
  if (current) chunks.push(current);
  return chunks.length ? chunks : [text];
}

function scoreVoice(voice: SpeechSynthesisVoice, lang: SpeechLang): number {
  const name = voice.name.toLowerCase();
  const vLang = voice.lang.toLowerCase();
  let score = 0;

  if (lang === "ta-IN") {
    if (vLang === "ta-in") score += 100;
    else if (vLang.startsWith("ta")) score += 85;
    else return -1;

    if (TA_MALE_HINTS.some((h) => name.includes(h))) score += 30;
    if (name.includes("natural") || name.includes("online") || name.includes("neural")) score += 20;
    if (name.includes("google")) score += 15;
    return score;
  }

  // English scoring (prefer natural male voices)
  if (vLang === "en-in") score += 92;
  else if (vLang === "en-gb") score += 90;
  else if (vLang === "en-us") score += 88;
  else if (vLang.startsWith("en")) score += 75;
  else return -1;

  if (name.includes("natural") || name.includes("online") || name.includes("neural")) score += 28;
  if (name.includes("enhanced") || name.includes("premium")) score += 18;
  if (EN_MALE_HINTS.some((h) => name.includes(h))) score += 45;
  if (EN_FEMALE_HINTS.some((h) => name.includes(h))) score -= 28;
  if (voice.default) score += 2;
  return score;
}

export function pickBestMaleVoice(
  lang: SpeechLang,
  voices: SpeechSynthesisVoice[]
): SpeechSynthesisVoice | null {
  if (!voices.length) return null;
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = -1;
  for (const voice of voices) {
    const s = scoreVoice(voice, lang);
    if (s > bestScore) {
      bestScore = s;
      best = voice;
    }
  }
  if (best) return best;
  // If no Tamil voice installed on device, return null so caller can warn cleanly rather than speaking Tamil with an English voice
  if (lang === "ta-IN") return null;
  return voices.find((v) => v.lang.toLowerCase().startsWith("en")) || voices[0];
}

function getAudioContextCtor(): typeof AudioContext | null {
  const win = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function base64ToArrayBuffer(base64: string): ArrayBuffer {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

/**
 * Reliable dual-engine TTS player:
 * 1. Primary: Server-side Gemini 3.8 Flash Lite TTS (natural male "Charon" WAV audio, EN & TA)
 *    played through a gesture-unlocked AudioContext + AnalyserNode (with HTMLAudioElement fallback).
 * 2. Fallback: Browser window.speechSynthesis with male voice ranking, sentence chunking,
 *    voiceschanged loading, and proper Chrome cancel/resume safeguards.
 */
export class JarvisSpeechEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeAudioEl: HTMLAudioElement | null = null;
  private activeObjectUrl: string | null = null;
  private audioCache = new Map<string, { bytes: ArrayBuffer; mimeType: string; lang: SpeechLang }>();
  private readonly maxAudioCache = 12;
  private activeRequestId = 0;
  private abortController: AbortController | null = null;
  private keepAliveTimer: number | null = null;
  private fallbackTimer: number | null = null;
  private voices: SpeechSynthesisVoice[] = [];
  private voicesLoaded = false;
  private webAudioUnlocked = false;
  private htmlAudioUnlocked = false;
  private htmlAudioPulseTimer: number | null = null;
  private lastSpeech: { text: string; lang: SpeechLang } | null = null;
  private lastUtteranceId = "";
  private ttsCooldownUntil = 0;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private startWatchdogTimer: number | null = null;
  private lastCancelAt = 0;

  constructor() {
    this.preloadVoices();
  }

  public preloadVoices(): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const refresh = () => {
      try {
        const list = window.speechSynthesis.getVoices();
        if (list.length) {
          this.voices = list;
          this.voicesLoaded = true;
        }
      } catch {
        // ignore
      }
    };
    refresh();
    window.speechSynthesis.addEventListener?.("voiceschanged", refresh);
  }

  /** Must be called on user gestures (pointerdown, keydown, click, submit) so async post-fetch audio plays automatically */
  public unlock(): void {
    try {
      const Ctx = getAudioContextCtor();
      if (Ctx) {
        if (!this.audioCtx || this.audioCtx.state === "closed") {
          this.audioCtx = new Ctx();
        }
        const ctx = this.audioCtx;
        if (!this.analyser) {
          this.analyser = ctx.createAnalyser();
          this.analyser.fftSize = 1024;
          this.analyser.smoothingTimeConstant = 0.78;
          this.analyser.connect(ctx.destination);
        }

        const primeBuffer = () => {
          if (this.webAudioUnlocked || ctx.state !== "running") return;
          try {
            const buf = ctx.createBuffer(1, 1, 22050);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            src.start(0);
            this.webAudioUnlocked = true;
          } catch {
            // ignore
          }
        };

        if (ctx.state === "suspended") {
          ctx.resume().then(primeBuffer).catch(() => {});
        } else {
          primeBuffer();
        }
      }

      // Unlock a reusable HTMLAudioElement inside the user gesture so subsequent async .play() succeeds
      if (!this.activeAudioEl) {
        this.activeAudioEl = new Audio();
        this.activeAudioEl.preload = "auto";
        this.activeAudioEl.setAttribute("playsinline", "true");
      }
      if (!this.htmlAudioUnlocked && this.activeAudioEl.paused) {
        const el = this.activeAudioEl;
        el.muted = true;
        el.src = SILENT_WAV_DATA_URI;
        el.play()
          .then(() => {
            // Only pause/reset if real response audio hasn't already taken over this element
            if (el.src === SILENT_WAV_DATA_URI) {
              el.pause();
              el.currentTime = 0;
            }
            el.muted = false;
            this.htmlAudioUnlocked = true;
          })
          .catch(() => {
            el.muted = false;
          });
      }

      this.preloadVoices();
    } catch {
      // ignore unlock errors
    }
  }

  public getLastSpeech(): { text: string; lang: SpeechLang } | null {
    return this.lastSpeech;
  }

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public stop(): void {
    this.activeRequestId++;

    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }

    if (this.fallbackTimer !== null) {
      window.clearTimeout(this.fallbackTimer);
      this.fallbackTimer = null;
    }

    if (this.startWatchdogTimer !== null) {
      window.clearTimeout(this.startWatchdogTimer);
      this.startWatchdogTimer = null;
    }

    if (this.keepAliveTimer !== null) {
      window.clearInterval(this.keepAliveTimer);
      this.keepAliveTimer = null;
    }

    if (this.htmlAudioPulseTimer !== null) {
      window.clearInterval(this.htmlAudioPulseTimer);
      this.htmlAudioPulseTimer = null;
    }

    this.activeUtterance = null;

    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
        this.activeSource.disconnect();
      } catch {
        // already stopped
      }
      this.activeSource = null;
    }

    if (this.activeAudioEl) {
      try {
        this.activeAudioEl.pause();
        this.activeAudioEl.currentTime = 0;
        this.activeAudioEl.onended = null;
        this.activeAudioEl.onerror = null;
      } catch {
        // ignore
      }
    }

    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        if (window.speechSynthesis.speaking || window.speechSynthesis.pending) {
          window.speechSynthesis.cancel();
          this.lastCancelAt = Date.now();
        }
      } catch {
        // ignore
      }
    }
  }

  public async replayLast(callbacks: SpeechCallbacks): Promise<void> {
    if (!this.lastSpeech) {
      callbacks.onError?.("There is no response to replay yet.");
      return;
    }
    this.unlock();
    await this.speak(
      { text: this.lastSpeech.text, langHint: this.lastSpeech.lang, force: true },
      callbacks
    );
  }

  public async speak(options: SpeakOptions, callbacks: SpeechCallbacks): Promise<void> {
    const cleanText = cleanTextForSpeech(options.text);
    if (!cleanText) return;

    // Prevent duplicate playback when the exact same response ID fires more than once
    if (options.utteranceId && !options.force && options.utteranceId === this.lastUtteranceId) {
      return;
    }
    if (options.utteranceId) {
      this.lastUtteranceId = options.utteranceId;
    }

    const lang = detectSpeechLanguage(cleanText, options.preferredLang, options.langHint);
    this.lastSpeech = { text: cleanText, lang };

    this.stop();
    const reqId = this.activeRequestId;
    const cacheKey = `${lang}::${cleanText}`;

    // Attempt 1: Server-side Gemini TTS (natural male WAV audio)
    try {
      let audioBytes: ArrayBuffer;
      let mimeType = "audio/wav";

      const cachedHit = this.audioCache.get(cacheKey);
      if (cachedHit) {
        audioBytes = cachedHit.bytes.slice(0);
        mimeType = cachedHit.mimeType;
      } else {
        if (Date.now() < this.ttsCooldownUntil) {
          throw new Error("tts-quota-cooldown");
        }
        const controller = new AbortController();
        this.abortController = controller;
        const res = await fetch("/api/tts", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: cleanText, language: lang }),
          signal: controller.signal,
        });
        if (this.abortController === controller) {
          this.abortController = null;
        }
        if (reqId !== this.activeRequestId) return;

        if (!res.ok) {
          if (res.status === 429) {
            this.ttsCooldownUntil = Date.now() + 45_000;
          }
          const errBody = await res.json().catch(() => ({}));
          throw new Error(errBody.error || `TTS HTTP ${res.status}`);
        }
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (reqId !== this.activeRequestId) return;
        if (!data.audioBase64) throw new Error("Empty TTS audio response.");

        audioBytes = base64ToArrayBuffer(data.audioBase64);
        mimeType = data.mimeType || "audio/wav";
        if (this.audioCache.size >= this.maxAudioCache) {
          const oldest = this.audioCache.keys().next().value;
          if (oldest) this.audioCache.delete(oldest);
        }
        this.audioCache.set(cacheKey, { bytes: audioBytes.slice(0), mimeType, lang });
      }

      if (reqId !== this.activeRequestId) return;

      const playedViaWebAudio = await this.playViaWebAudio(audioBytes, reqId, lang, callbacks);
      if (playedViaWebAudio) return;

      const playedViaElement = await this.playViaAudioElement(
        audioBytes,
        mimeType,
        reqId,
        lang,
        callbacks
      );
      if (playedViaElement === "played") return;

      // Fall through to browser speechSynthesis even if HTMLAudioElement hit autoplay block
      throw new Error(
        playedViaElement === "autoplay-blocked"
          ? "autoplay-blocked"
          : "Could not play generated audio."
      );
    } catch (err) {
      if (reqId !== this.activeRequestId) return;
      if ((err as { name?: string })?.name === "AbortError") return;

      const wasAutoplayBlocked =
        err instanceof Error && err.message === "autoplay-blocked";

      // Attempt 2: Browser SpeechSynthesis fallback (natural male voice)
      this.speakWithBrowserSynthesis(cleanText, lang, reqId, callbacks, wasAutoplayBlocked);
    }
  }

  private async playViaWebAudio(
    audioBytes: ArrayBuffer,
    reqId: number,
    lang: SpeechLang,
    callbacks: SpeechCallbacks
  ): Promise<boolean> {
    try {
      const Ctx = getAudioContextCtor();
      if (!Ctx) return false;

      if (!this.audioCtx || this.audioCtx.state === "closed") {
        this.audioCtx = new Ctx();
      }
      const ctx = this.audioCtx;
      if (ctx.state === "suspended") {
        await Promise.race([
          ctx.resume(),
          new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
        ]);
      }
      if (reqId !== this.activeRequestId) return true;
      if (ctx.state !== "running") return false;

      if (!this.analyser) {
        this.analyser = ctx.createAnalyser();
        this.analyser.fftSize = 1024;
        this.analyser.smoothingTimeConstant = 0.78;
        this.analyser.connect(ctx.destination);
      }

      const decoded = await ctx.decodeAudioData(audioBytes.slice(0));
      if (reqId !== this.activeRequestId) return true;

      const source = ctx.createBufferSource();
      source.buffer = decoded;
      source.connect(this.analyser);
      this.activeSource = source;

      source.onended = () => {
        if (this.activeSource === source) {
          this.activeSource = null;
          if (reqId === this.activeRequestId) callbacks.onEnd?.();
        }
      };

      // Start playback first so audio immediately begins even if UI callbacks toggle SpeechRecognition
      source.start(0);
      callbacks.onStart?.("gemini-tts", lang, this.analyser);
      return true;
    } catch {
      return false;
    }
  }

  private async playViaAudioElement(
    audioBytes: ArrayBuffer,
    mimeType: string,
    reqId: number,
    lang: SpeechLang,
    callbacks: SpeechCallbacks
  ): Promise<"played" | "autoplay-blocked" | "failed"> {
    try {
      if (this.activeObjectUrl) {
        URL.revokeObjectURL(this.activeObjectUrl);
        this.activeObjectUrl = null;
      }
      const blob = new Blob([audioBytes], { type: mimeType });
      const url = URL.createObjectURL(blob);
      this.activeObjectUrl = url;

      const audio = this.activeAudioEl || new Audio();
      this.activeAudioEl = audio;
      audio.muted = false;
      audio.volume = 1;
      audio.src = url;

      audio.onended = () => {
        if (this.htmlAudioPulseTimer !== null) {
          window.clearInterval(this.htmlAudioPulseTimer);
          this.htmlAudioPulseTimer = null;
        }
        if (reqId === this.activeRequestId) {
          if (this.activeObjectUrl) {
            URL.revokeObjectURL(this.activeObjectUrl);
            this.activeObjectUrl = null;
          }
          callbacks.onEnd?.();
        }
      };
      audio.onerror = () => {
        if (this.htmlAudioPulseTimer !== null) {
          window.clearInterval(this.htmlAudioPulseTimer);
          this.htmlAudioPulseTimer = null;
        }
        if (reqId === this.activeRequestId) {
          callbacks.onError?.("Audio element failed to play the response.");
        }
      };

      await audio.play();
      if (reqId !== this.activeRequestId) {
        audio.pause();
        return "played";
      }
      // Subtle cadence pulse strictly while HTMLAudioElement is genuinely playing
      this.htmlAudioPulseTimer = window.setInterval(() => {
        if (reqId !== this.activeRequestId || audio.paused || audio.ended) {
          if (this.htmlAudioPulseTimer !== null) {
            window.clearInterval(this.htmlAudioPulseTimer);
            this.htmlAudioPulseTimer = null;
          }
          return;
        }
        callbacks.onWordPulse?.(0.68);
      }, 140);
      callbacks.onStart?.("gemini-tts", lang, null);
      return "played";
    } catch (err) {
      const name = (err as { name?: string })?.name || "";
      if (name === "NotAllowedError") return "autoplay-blocked";
      return "failed";
    }
  }

  private speakWithBrowserSynthesis(
    text: string,
    lang: SpeechLang,
    reqId: number,
    callbacks: SpeechCallbacks,
    autoplayWasBlocked = false
  ): void {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      callbacks.onError?.(
        autoplayWasBlocked
          ? "Browser blocked automatic audio. Tap Replay Voice to hear JARVIS."
          : "No text-to-speech engine is available in this browser.",
        autoplayWasBlocked
      );
      return;
    }

    const synth = window.speechSynthesis;

    const launchWithVoices = () => {
      if (reqId !== this.activeRequestId) return;
      const latest = synth.getVoices();
      if (latest.length) {
        this.voices = latest;
        this.voicesLoaded = true;
      }

      const voice = pickBestMaleVoice(lang, this.voices);
      // Only refuse Tamil if browser voices HAVE loaded and truly contain no Tamil voice
      if (lang === "ta-IN" && this.voices.length > 0 && !voice) {
        callbacks.onError?.(
          "No Tamil voice is installed in this browser, and cloud speech is currently rate-limited. Tap Replay Voice later or install a Tamil voice pack."
        );
        return;
      }

      const chunks = splitIntoChunks(text, 220);
      let idx = 0;
      let startedNotified = false;

      const clearTimers = () => {
        if (this.keepAliveTimer !== null) {
          window.clearInterval(this.keepAliveTimer);
          this.keepAliveTimer = null;
        }
        if (this.startWatchdogTimer !== null) {
          window.clearTimeout(this.startWatchdogTimer);
          this.startWatchdogTimer = null;
        }
      };

      const speakNext = () => {
        if (reqId !== this.activeRequestId) return;
        if (idx >= chunks.length) {
          clearTimers();
          this.activeUtterance = null;
          callbacks.onEnd?.();
          return;
        }

        const utter = new SpeechSynthesisUtterance(chunks[idx++]);
        // Retain strong reference so Chrome never garbage-collects utterances mid-speech
        this.activeUtterance = utter;
        utter.lang = voice?.lang || lang;
        if (voice) utter.voice = voice;
        utter.rate = lang === "ta-IN" ? 0.96 : 1.02;
        utter.pitch = 0.94; // Slightly deeper, calm male tone
        utter.volume = 1;

        utter.onstart = () => {
          if (reqId !== this.activeRequestId) return;
          if (this.startWatchdogTimer !== null) {
            window.clearTimeout(this.startWatchdogTimer);
            this.startWatchdogTimer = null;
          }
          if (!startedNotified) {
            startedNotified = true;
            callbacks.onStart?.("browser-tts", lang, null);
          }
          callbacks.onWordPulse?.(0.75);
        };

        utter.onboundary = () => {
          if (reqId !== this.activeRequestId) return;
          callbacks.onWordPulse?.(0.85);
        };

        utter.onend = () => {
          if (reqId !== this.activeRequestId) return;
          speakNext();
        };

        utter.onerror = (ev) => {
          if (reqId !== this.activeRequestId) return;
          clearTimers();
          this.activeUtterance = null;
          if (ev.error === "canceled" || ev.error === "interrupted") return;
          if (ev.error === "not-allowed") {
            callbacks.onError?.(
              "Browser blocked automatic speech. Tap Play to hear JARVIS.",
              true
            );
            return;
          }
          callbacks.onError?.(`Speech synthesis failed (${ev.error || "unknown error"}).`);
        };

        try {
          // If Chrome left synthesis paused, nudge resume before speaking
          if (synth.paused) {
            synth.resume();
          }
          synth.speak(utter);
          if (!startedNotified) {
            if (this.startWatchdogTimer !== null) window.clearTimeout(this.startWatchdogTimer);
            this.startWatchdogTimer = window.setTimeout(() => {
              if (reqId !== this.activeRequestId || startedNotified) return;
              if (!synth.speaking && !synth.pending) {
                clearTimers();
                this.activeUtterance = null;
                callbacks.onError?.(
                  autoplayWasBlocked
                    ? "Browser blocked automatic speech. Tap Play to hear JARVIS."
                    : "Browser speech did not start. Tap Play to hear JARVIS.",
                  true
                );
              }
            }, 1800);
          }
        } catch {
          clearTimers();
          this.activeUtterance = null;
          callbacks.onError?.("Could not start browser speech synthesis.");
        }
      };

      // Chrome long-speech pause bug keep-alive
      this.keepAliveTimer = window.setInterval(() => {
        if (reqId !== this.activeRequestId) {
          if (this.keepAliveTimer !== null) window.clearInterval(this.keepAliveTimer);
          return;
        }
        if (synth.speaking && synth.paused) {
          try {
            synth.resume();
          } catch {
            // ignore
          }
        }
      }, 3500);

      // Always leave >=120ms after any synth.cancel() call so Chrome doesn't kill the new utterance
      const activeOrPending = synth.speaking || synth.pending;
      if (activeOrPending) {
        try {
          synth.cancel();
          this.lastCancelAt = Date.now();
        } catch {
          // ignore
        }
      }
      const elapsedSinceCancel = Date.now() - this.lastCancelAt;
      const delay = this.lastCancelAt > 0 && elapsedSinceCancel < 90 ? 90 - elapsedSinceCancel : 0;

      this.fallbackTimer = window.setTimeout(() => {
        this.fallbackTimer = null;
        speakNext();
      }, delay);
    };

    // Wait briefly on first run if Chrome hasn't populated getVoices() yet
    if (!this.voicesLoaded && synth.getVoices().length === 0) {
      let settled = false;
      const onVoices = () => {
        if (settled) return;
        settled = true;
        synth.removeEventListener?.("voiceschanged", onVoices);
        launchWithVoices();
      };
      synth.addEventListener?.("voiceschanged", onVoices);
      window.setTimeout(onVoices, 200);
      return;
    }

    launchWithVoices();
  }
}
