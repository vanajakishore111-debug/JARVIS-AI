import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  History,
  KeyRound,
  Lock,
  Mic,
  MicOff,
  RotateCcw,
  Send,
  Unlock,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { ChatPanel } from "./components/ChatPanel";
import { PinModal, type PinModalMode } from "./components/PinModal";
import { StudyAssistantPanel } from "./components/StudyAssistantPanel";
import { VaultPanel } from "./components/VaultPanel";
import { VoiceEnrollmentPanel } from "./components/VoiceEnrollmentPanel";
import { VoiceVisualizer } from "./components/VoiceVisualizer";
import {
  LiveAudioRingBuffer,
  decodeBlobToAcousticVector,
  detectBrowserCapabilities,
  extractAcousticVector,
  isLikelyPersonalCommand,
  matchesWakePhrase,
  verifySpeakerAgainstSamples,
} from "./lib/audioEngine";
import { JarvisSpeechEngine } from "./lib/speechEngine";
import {
  clearChatHistory,
  deleteAllVoiceSamples,
  deleteVaultItem,
  deleteVoiceSample,
  hasPinConfigured,
  loadChatHistory,
  loadVaultItems,
  loadVoiceProfileMeta,
  loadVoiceSamples,
  saveChatHistory,
  saveVaultItem,
  saveVoiceProfileMeta,
  saveVoiceSample,
} from "./lib/secureStore";
import type {
  AppTab,
  BrowserCapabilities,
  ChatMessage,
  CoreStatus,
  LanguageMode,
  MicStatus,
  VaultCategory,
  VaultItem,
  VerificationResult,
  VoiceProfileMeta,
  VoiceSampleRecord,
} from "./types";

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: ((ev: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

const SESSION_DURATION_MS = 2 * 60 * 1000;
const DEFAULT_OWNER_NAME = "Harish";
const FOLLOW_UP_WINDOW_MS = 30_000;
const INTERIM_SILENCE_COMMIT_MS = 950;

function resolveOwnerName(raw?: string | null): string {
  const trimmed = (raw || "").trim();
  if (!trimmed || trimmed.toLowerCase() === "owner") return DEFAULT_OWNER_NAME;
  return trimmed;
}

function makeId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

function UnlockTimer({ until }: { until: number }) {
  const [sec, setSec] = useState(() => Math.max(0, Math.ceil((until - Date.now()) / 1000)));
  useEffect(() => {
    const update = () => setSec(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    update();
    const id = window.setInterval(update, 1000);
    return () => window.clearInterval(id);
  }, [until]);
  return <span>{sec}s</span>;
}

export default function App() {
  const [capabilities] = useState<BrowserCapabilities>(() => detectBrowserCapabilities());
  const [activeTab, setActiveTab] = useState<AppTab>("assistant");
  const [historyOpen, setHistoryOpen] = useState(false);
  const [language, setLanguage] = useState<LanguageMode>("auto");
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);

  // Core voice HUD state
  const [coreStatus, setCoreStatus] = useState<CoreStatus>("STANDBY");
  const [isPrivacyMuted, setIsPrivacyMuted] = useState(false);
  const [listeningActive, setListeningActive] = useState(false);
  const [micPermissionHint, setMicPermissionHint] = useState("");
  const [speechError, setSpeechError] = useState("");
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [lastHeardSpeech, setLastHeardSpeech] = useState("");
  const [liveCaption, setLiveCaption] = useState("");
  const [commandInput, setCommandInput] = useState("");
  const [hasReplayableSpeech, setHasReplayableSpeech] = useState(false);
  const [pendingSpeech, setPendingSpeech] = useState<{
    id: string;
    text: string;
    language: "en-US" | "ta-IN";
    force: boolean;
  } | null>(null);

  // Security & Enrollment state
  const [profile, setProfile] = useState<VoiceProfileMeta | null>(null);
  const [samples, setSamples] = useState<VoiceSampleRecord[]>([]);
  const [hasPin, setHasPin] = useState(false);
  const [unlockedUntil, setUnlockedUntil] = useState(0);
  const [unlockMethod, setUnlockMethod] = useState<"voice" | "pin" | null>(null);
  const [lastVerification, setLastVerification] = useState<VerificationResult | null>(null);

  // App data
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadChatHistory());
  const [chatBusy, setChatBusy] = useState(false);
  const [vaultItems, setVaultItems] = useState<VaultItem[]>([]);
  const [studyInitialTopic, setStudyInitialTopic] = useState("");

  // PIN modal
  const [pinModalOpen, setPinModalOpen] = useState(false);
  const [pinModalMode, setPinModalMode] = useState<PinModalMode>("unlock");
  const [pinModalReason, setPinModalReason] = useState<string | undefined>(undefined);
  const pinSuccessActionRef = useRef<(() => void | Promise<void>) | null>(null);

  // Audio visualization & lifecycle refs
  const [micAnalyser, setMicAnalyser] = useState<AnalyserNode | null>(null);
  const [ttsAnalyser, setTtsAnalyser] = useState<AnalyserNode | null>(null);
  const speechPulseRef = useRef(0);
  const speechEngineRef = useRef<JarvisSpeechEngine | null>(null);
  if (!speechEngineRef.current) {
    speechEngineRef.current = new JarvisSpeechEngine();
  }
  const ringBufferRef = useRef<LiveAudioRingBuffer | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const isSpeakingRef = useRef(false);
  const recognitionPausedForSpeechRef = useRef(false);
  const privacyMutedRef = useRef(false);
  const listeningDesiredRef = useRef(true);
  const awakeForCommandRef = useRef(false);
  const awakeTimeoutRef = useRef<number>(0);
  const interimCommitTimerRef = useRef<number>(0);
  const latestInterimRef = useRef("");
  const greetedOwnerRef = useRef(false);
  const lastHandledRef = useRef<{ text: string; ts: number }>({ text: "", ts: 0 });
  const samplesRef = useRef<VoiceSampleRecord[]>([]);
  const profileRef = useRef<VoiceProfileMeta | null>(null);
  const unlockedUntilRef = useRef(0);
  const vaultItemsRef = useRef<VaultItem[]>([]);
  const languageRef = useRef<LanguageMode>("auto");
  const messagesRef = useRef<ChatMessage[]>([]);
  const unlockMethodRef = useRef<"voice" | "pin" | null>(null);
  const voiceReplyRef = useRef(true);
  const lastAutoSpokenMsgIdRef = useRef("");
  const activeTabRef = useRef<AppTab>("assistant");
  const autoStartAttemptedRef = useRef(false);
  const inFlightChatRef = useRef<{ text: string; ts: number } | null>(null);
  const historySaveTimerRef = useRef<number>(0);

  // Keep refs fresh for async voice callbacks
  useEffect(() => {
    samplesRef.current = samples;
  }, [samples]);
  useEffect(() => {
    profileRef.current = profile;
  }, [profile]);
  useEffect(() => {
    unlockedUntilRef.current = unlockedUntil;
  }, [unlockedUntil]);
  useEffect(() => {
    vaultItemsRef.current = vaultItems;
  }, [vaultItems]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  useEffect(() => {
    unlockMethodRef.current = unlockMethod;
  }, [unlockMethod]);
  useEffect(() => {
    voiceReplyRef.current = voiceReplyEnabled;
  }, [voiceReplyEnabled]);
  useEffect(() => {
    privacyMutedRef.current = isPrivacyMuted;
  }, [isPrivacyMuted]);
  useEffect(() => {
    activeTabRef.current = activeTab;
  }, [activeTab]);

  // Load encrypted local profile, voice samples, PIN status, and vault items
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [meta, loadedSamples, pinExists, loadedVault] = await Promise.all([
        loadVoiceProfileMeta(),
        loadVoiceSamples(),
        hasPinConfigured(),
        loadVaultItems(),
      ]);
      if (cancelled) return;
      setProfile(meta);
      setSamples(loadedSamples);
      setHasPin(pinExists);
      setVaultItems(loadedVault);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Debounced conversation history persistence so UI stays responsive on mobile
  useEffect(() => {
    window.clearTimeout(historySaveTimerRef.current);
    historySaveTimerRef.current = window.setTimeout(() => {
      saveChatHistory(messages);
    }, 250);
    return () => window.clearTimeout(historySaveTimerRef.current);
  }, [messages]);

  // Session auto-lock timeout (avoids re-rendering the entire App every second)
  useEffect(() => {
    if (unlockedUntil <= 0) return;
    const msLeft = unlockedUntil - Date.now();
    if (msLeft <= 0) {
      setUnlockedUntil(0);
      setUnlockMethod(null);
      return;
    }
    const id = window.setTimeout(() => {
      setUnlockedUntil(0);
      setUnlockMethod(null);
    }, msLeft);
    return () => window.clearTimeout(id);
  }, [unlockedUntil]);

  const isUnlocked = unlockedUntil > Date.now();

  const grantUnlockedSession = useCallback((method: "voice" | "pin") => {
    setUnlockedUntil(Date.now() + SESSION_DURATION_MS);
    setUnlockMethod(method);
  }, []);

  const lockSessionNow = useCallback(() => {
    setUnlockedUntil(0);
    setUnlockMethod(null);
    awakeForCommandRef.current = false;
    setLiveCaption("Private session locked.");
  }, []);

  const openPinFlow = useCallback(
    (mode: PinModalMode, reason: string, onSuccess: () => void | Promise<void>) => {
      pinSuccessActionRef.current = onSuccess;
      setPinModalMode(mode);
      setPinModalReason(reason);
      setPinModalOpen(true);
    },
    []
  );

  const settleIdleStatus = useCallback(() => {
    if (isSpeakingRef.current) {
      setCoreStatus("SPEAKING");
    } else if (!privacyMutedRef.current && ringBufferRef.current?.isRunning()) {
      setCoreStatus("LISTENING");
    } else {
      setCoreStatus("STANDBY");
    }
  }, []);

  const extendAwakeWindow = useCallback(() => {
    awakeForCommandRef.current = true;
    window.clearTimeout(awakeTimeoutRef.current);
    awakeTimeoutRef.current = window.setTimeout(() => {
      awakeForCommandRef.current = false;
    }, FOLLOW_UP_WINDOW_MS);
  }, []);

  const resumeRecognitionAfterSpeech = useCallback(() => {
    if (awakeForCommandRef.current) {
      extendAwakeWindow();
    }
    if (!recognitionPausedForSpeechRef.current) return;
    recognitionPausedForSpeechRef.current = false;
    if (
      listeningDesiredRef.current &&
      !privacyMutedRef.current &&
      activeTabRef.current !== "voice" &&
      recognitionRef.current
    ) {
      const tryRestart = (attempt: number) => {
        if (
          isSpeakingRef.current ||
          !listeningDesiredRef.current ||
          privacyMutedRef.current ||
          activeTabRef.current === "voice" ||
          !recognitionRef.current
        ) {
          return;
        }
        try {
          recognitionRef.current.start();
        } catch {
          if (attempt < 2) {
            window.setTimeout(() => tryRestart(attempt + 1), 350);
          }
        }
      };
      window.setTimeout(() => tryRestart(0), 120);
    }
  }, [extendAwakeWindow]);

  const stopSpeaking = useCallback(() => {
    speechEngineRef.current?.stop();
    speechPulseRef.current = 0;
    setTtsAnalyser(null);
    isSpeakingRef.current = false;
    settleIdleStatus();
    resumeRecognitionAfterSpeech();
  }, [settleIdleStatus, resumeRecognitionAfterSpeech]);

  const buildSpeechCallbacks = useCallback(
    () => ({
      onStart: (_mode: "gemini-tts" | "browser-tts" | "idle", _lang: "en-US" | "ta-IN", analyser: AnalyserNode | null) => {
        isSpeakingRef.current = true;
        setSpeechError("");
        setAutoplayBlocked(false);
        setHasReplayableSpeech(true);
        setTtsAnalyser(analyser);
        setCoreStatus("SPEAKING");
        // Pause SpeechRecognition so JARVIS never hears or interrupts itself
        if (recognitionRef.current) {
          try {
            recognitionPausedForSpeechRef.current = true;
            recognitionRef.current.stop();
          } catch {
            // ignore
          }
        }
      },
      onWordPulse: (strength: number) => {
        speechPulseRef.current = Math.max(speechPulseRef.current, strength);
      },
      onEnd: () => {
        speechPulseRef.current = 0;
        setTtsAnalyser(null);
        isSpeakingRef.current = false;
        settleIdleStatus();
        resumeRecognitionAfterSpeech();
      },
      onError: (msg: string, blockedByAutoplay?: boolean) => {
        speechPulseRef.current = 0;
        setTtsAnalyser(null);
        isSpeakingRef.current = false;
        setSpeechError(msg);
        setAutoplayBlocked(Boolean(blockedByAutoplay));
        setHasReplayableSpeech(true);
        settleIdleStatus();
        resumeRecognitionAfterSpeech();
      },
    }),
    [settleIdleStatus, resumeRecognitionAfterSpeech]
  );

  const speakText = useCallback(
    async (text: string, langHint?: "en-US" | "ta-IN", force = false, utteranceId?: string) => {
      if (!voiceReplyRef.current && !force) return;
      const clean = text.trim();
      if (!clean) return;
      setSpeechError("");
      setAutoplayBlocked(false);
      setHasReplayableSpeech(true);
      await speechEngineRef.current?.speak(
        {
          text: clean,
          utteranceId,
          langHint,
          preferredLang: languageRef.current,
          force,
        },
        buildSpeechCallbacks()
      );
    },
    [buildSpeechCallbacks]
  );

  // Automatically speak every newly completed Gemini response exactly once (never duplicates, never requires Replay)
  useEffect(() => {
    if (!pendingSpeech) return;
    if (lastAutoSpokenMsgIdRef.current === pendingSpeech.id) return;
    lastAutoSpokenMsgIdRef.current = pendingSpeech.id;

    const { id, text, language: speechLang, force } = pendingSpeech;
    setPendingSpeech(null);

    if (!voiceReplyRef.current && !force) {
      setHasReplayableSpeech(true);
      return;
    }

    void speakText(text, speechLang, force, id);
  }, [pendingSpeech, speakText]);

  const handleReplayVoice = useCallback(async () => {
    speechEngineRef.current?.unlock();
    setSpeechError("");
    setAutoplayBlocked(false);
    const engine = speechEngineRef.current;
    if (engine?.getLastSpeech()) {
      await engine.replayLast(buildSpeechCallbacks());
      return;
    }
    const lastReply = [...messagesRef.current].reverse().find((m) => m.role === "assistant");
    if (lastReply) {
      await speakText(lastReply.text, lastReply.language, true);
    }
  }, [buildSpeechCallbacks, speakText]);

  const buildVaultSummary = useCallback(() => {
    const items = vaultItemsRef.current;
    if (!items.length) return "The owner's vault is currently empty.";
    return items
      .slice(0, 20)
      .map((item) => {
        const status = item.completed ? "[done]" : "[open]";
        const due = item.due ? ` (due: ${item.due})` : "";
        return `- ${item.category} ${status}: ${item.content}${due}`;
      })
      .join("\n");
  }, []);

  const addVaultItemInternal = useCallback(
    async (category: VaultCategory, content: string, due?: string) => {
      const item: VaultItem = {
        id: makeId(),
        category,
        content,
        due,
        completed: false,
        createdAt: Date.now(),
      };
      await saveVaultItem(item);
      setVaultItems((prev) => [item, ...prev]);
    },
    []
  );

  const sendToAssistant = useCallback(
    async (
      rawText: string,
      options: {
        source: "voice" | "text";
        verificationStatus?: "verified" | "unverified" | "pin" | "public" | "unavailable";
        verificationScore?: number;
        allowPrivate?: boolean;
      }
    ) => {
      const text = rawText.trim();
      if (!text) return;

      // Prevent duplicate concurrent requests for the exact same prompt
      const nowReq = Date.now();
      const prevInFlight = inFlightChatRef.current;
      if (
        prevInFlight &&
        prevInFlight.text.toLowerCase() === text.toLowerCase() &&
        nowReq - prevInFlight.ts < 8000
      ) {
        return;
      }
      inFlightChatRef.current = { text, ts: nowReq };

      const personalRequest = isLikelyPersonalCommand(text);
      const currentlyUnlocked =
        Boolean(options.allowPrivate) || Date.now() < unlockedUntilRef.current;

      setMessages((prev) => [
        ...prev,
        {
          id: makeId(),
          role: "user",
          text,
          timestamp: Date.now(),
          language: /[\u0B80-\u0BFF]/.test(text) ? "ta-IN" : "en-US",
          source: options.source,
          verification: options.verificationStatus
            ? { status: options.verificationStatus, score: options.verificationScore }
            : undefined,
        },
      ]);

      // Block private commands immediately if speaker is unverified
      if (personalRequest && !currentlyUnlocked) {
        const isTamil = /[\u0B80-\u0BFF]/.test(text) || languageRef.current === "ta-IN";
        const refusal = isTamil
          ? "குரல் உறுதிப்படுத்தப்படவில்லை. தனிப்பட்ட தகவல்கள் பூட்டப்பட்டுள்ளன. மீண்டும் பேசுங்கள் அல்லது பின் எண்ணைப் பயன்படுத்தவும்."
          : "Voice not verified. Private access remains locked. Please try again with your voice or unlock with your PIN.";

        const refusalId = makeId();
        setLiveCaption(refusal);
        setMessages((prev) => [
          ...prev,
          {
            id: refusalId,
            role: "assistant",
            text: refusal,
            timestamp: Date.now(),
            language: isTamil ? "ta-IN" : "en-US",
            verification: { status: "unverified", score: options.verificationScore },
          },
        ]);
        setPendingSpeech({
          id: refusalId,
          text: refusal,
          language: isTamil ? "ta-IN" : "en-US",
          force: options.source === "voice",
        });
        if (inFlightChatRef.current?.text === text) {
          inFlightChatRef.current = null;
        }
        return;
      }

      setChatBusy(true);
      setCoreStatus("THINKING");
      try {
        const historyPayload = messagesRef.current.slice(-8).map((m) => ({
          role: m.role,
          text: m.text,
        }));

        const res = await fetch("/api/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            message: text,
            language: languageRef.current,
            history: historyPayload,
            verified: currentlyUnlocked,
            ownerName: resolveOwnerName(profileRef.current?.ownerName),
            vaultSummary: currentlyUnlocked ? buildVaultSummary() : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Gemini API request failed.");

        if (currentlyUnlocked && data.vaultAction?.type) {
          const action = data.vaultAction;
          if (action.type === "add_note" && action.content) {
            await addVaultItemInternal("note", action.content);
          } else if (action.type === "add_reminder" && action.content) {
            await addVaultItemInternal("reminder", action.content, action.due);
          } else if (action.type === "add_goal" && action.content) {
            await addVaultItemInternal("goal", action.content);
          } else if (action.type === "list_vault") {
            setActiveTab("vault");
          } else if (action.type === "lock_session") {
            lockSessionNow();
          } else if (action.type === "open_study") {
            setActiveTab("study");
          } else if (action.type === "open_enrollment") {
            setActiveTab("voice");
          }
        } else if (data.vaultAction?.type === "open_study") {
          setActiveTab("study");
        }

        if (data.followUpStudyTopic) {
          setStudyInitialTopic(data.followUpStudyTopic);
        }

        const replyText = typeof data.reply === "string" && data.reply.trim()
          ? data.reply.trim()
          : "";
        if (!replyText) {
          throw new Error("Gemini returned an empty response. Please try asking again.");
        }
        const replyLang: "en-US" | "ta-IN" =
          data.speechLang === "ta-IN" || /[\u0B80-\u0BFF]/.test(replyText) ? "ta-IN" : "en-US";
        const spokenReplyText =
          typeof data.spokenText === "string" && data.spokenText.trim()
            ? data.spokenText.trim()
            : replyText;
        const assistantId = makeId();
        setLiveCaption(replyText);
        setMessages((prev) => [
          ...prev,
          {
            id: assistantId,
            role: "assistant",
            text: replyText,
            timestamp: Date.now(),
            language: replyLang,
            verification: {
              status: data.isPersonalAction
                ? currentlyUnlocked
                  ? unlockMethodRef.current === "pin"
                    ? "pin"
                    : "verified"
                  : "unverified"
                : "public",
              score: options.verificationScore,
            },
          },
        ]);

        // Keep conversation window open for natural follow-up voice questions
        if (options.source === "voice") {
          extendAwakeWindow();
        }

        // Queue exact completed Gemini response (verbalized if Maths) for automatic one-time speech playback
        setPendingSpeech({
          id: assistantId,
          text: spokenReplyText,
          language: replyLang,
          force: options.source === "voice",
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : "Could not reach Gemini AI.";
        setSpeechError(message);
        setLiveCaption(message);
        settleIdleStatus();
      } finally {
        if (inFlightChatRef.current?.text === text) {
          inFlightChatRef.current = null;
        }
        setChatBusy(false);
      }
    },
    [addVaultItemInternal, buildVaultSummary, extendAwakeWindow, lockSessionNow, settleIdleStatus]
  );

  // Real acoustic verification against the live PCM rolling buffer
  const runRingBufferVerification = useCallback((): VerificationResult => {
    const enrolled = samplesRef.current;
    const threshold = profileRef.current?.threshold ?? 0.76;
    if (!enrolled.length) {
      return {
        verified: false,
        score: 0,
        cosineScore: 0,
        pitchMatchScore: 0,
        threshold,
        reason: "Voice profile not enrolled yet.",
        timestamp: Date.now(),
        unavailable: true,
      };
    }

    const ring = ringBufferRef.current;
    if (!ring || !ring.isRunning()) {
      return {
        verified: false,
        score: 0,
        cosineScore: 0,
        pitchMatchScore: 0,
        threshold,
        reason: "Live audio verification unavailable.",
        timestamp: Date.now(),
        unavailable: true,
      };
    }

    const recent = ring.getRecentSamples(3.2);
    const vec = extractAcousticVector(recent, ring.getSampleRate());
    if (!vec) {
      return {
        verified: false,
        score: 0,
        cosineScore: 0,
        pitchMatchScore: 0,
        threshold,
        reason: "Audio too brief to verify.",
        timestamp: Date.now(),
      };
    }

    return verifySpeakerAgainstSamples(vec, enrolled, threshold);
  }, []);

  const handleRecognizedUtterance = useCallback(
    (transcript: string) => {
      const cleaned = transcript.trim();
      if (!cleaned || isSpeakingRef.current || privacyMutedRef.current) return;
      if (activeTabRef.current === "voice") return;

      window.clearTimeout(interimCommitTimerRef.current);
      latestInterimRef.current = "";

      const now = Date.now();
      if (
        lastHandledRef.current.text.toLowerCase() === cleaned.toLowerCase() &&
        now - lastHandledRef.current.ts < 3000
      ) {
        return;
      }

      const wake = matchesWakePhrase(cleaned);
      // Accept utterance if it includes the wake phrase OR we're inside the active follow-up window
      if (!wake.matched && !awakeForCommandRef.current) {
        setLastHeardSpeech(cleaned);
        setLiveCaption('Say "Hello JARVIS" or "Hey JARVIS" to activate.');
        return;
      }

      lastHandledRef.current = { text: cleaned, ts: now };
      setLastHeardSpeech(cleaned);
      setCoreStatus("VERIFYING");

      const result = runRingBufferVerification();
      setLastVerification(result);

      if (result.verified) {
        grantUnlockedSession("voice");
      }

      const ownerName = resolveOwnerName(profileRef.current?.ownerName);
      const command = wake.matched ? wake.remainder : cleaned;
      const isTamil = /[\u0B80-\u0BFF]/.test(cleaned) || languageRef.current === "ta-IN";

      // User activated JARVIS with a pure wake greeting (e.g. "Hello JARVIS" / "Hey JARVIS")
      if (!command) {
        extendAwakeWindow();

        // Enrolled profile failed verification — block private greeting/access politely
        if (!result.verified && !result.unavailable && samplesRef.current.length > 0) {
          const msg = isTamil
            ? "குரல் உறுதிப்படுத்தப்படவில்லை. தனிப்பட்ட அணுகல் பூட்டப்பட்டுள்ளது."
            : "Voice not recognized. Private access stays locked.";
          const msgId = makeId();
          setLiveCaption(msg);
          setPendingSpeech({ id: msgId, text: msg, language: isTamil ? "ta-IN" : "en-US", force: true });
          return;
        }

        // Greet owner by name (avoid repeating unnecessarily on consecutive wake-checks)
        const greeting = greetedOwnerRef.current
          ? isTamil
            ? `ஆம் ${ownerName}, நான் கேட்கிறேன்.`
            : `Yes ${ownerName}, I'm listening.`
          : isTamil
            ? `வணக்கம் ${ownerName}! நான் ஜார்விஸ். உங்களுக்கு நான் எவ்வாறு உதவலாம்?`
            : `Hi ${ownerName}! I am JARVIS. How can I help you?`;

        greetedOwnerRef.current = true;
        const greetId = makeId();
        setLiveCaption(greeting);
        setMessages((prev) => [
          ...prev,
          {
            id: greetId,
            role: "assistant",
            text: greeting,
            timestamp: Date.now(),
            language: isTamil ? "ta-IN" : "en-US",
            verification: {
              status: result.verified ? "verified" : result.unavailable ? "unavailable" : "public",
              score: result.score,
            },
          },
        ]);
        setPendingSpeech({
          id: greetId,
          text: greeting,
          language: isTamil ? "ta-IN" : "en-US",
          force: true,
        });
        return;
      }

      // A complete command or question was spoken — send directly to Gemini AI!
      extendAwakeWindow();
      const allowPrivate = result.verified || Date.now() < unlockedUntilRef.current;
      void sendToAssistant(command, {
        source: "voice",
        verificationStatus: result.verified
          ? "verified"
          : result.unavailable
            ? "unavailable"
            : Date.now() < unlockedUntilRef.current
              ? "pin"
              : "unverified",
        verificationScore: result.score,
        allowPrivate,
      });
    },
    [extendAwakeWindow, grantUnlockedSession, runRingBufferVerification, sendToAssistant]
  );

  const stopContinuousListening = useCallback(() => {
    awakeForCommandRef.current = false;
    window.clearTimeout(awakeTimeoutRef.current);
    window.clearTimeout(interimCommitTimerRef.current);
    latestInterimRef.current = "";

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.abort();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    if (ringBufferRef.current) {
      ringBufferRef.current.stop();
      ringBufferRef.current = null;
    }
    setMicAnalyser(null);
    setListeningActive(false);
    if (!isSpeakingRef.current) setCoreStatus("STANDBY");
  }, []);

  const startContinuousListening = useCallback(async () => {
    if (privacyMutedRef.current) return;
    setMicPermissionHint("");

    if (!capabilities.hasMediaDevices) {
      setMicPermissionHint("Microphone access is unavailable in this browser.");
      setCoreStatus("STANDBY");
      return;
    }
    if (!capabilities.hasSpeechRecognition) {
      setMicPermissionHint(
        "Continuous wake-word listening ('Hey JARVIS') is not supported by this browser. Use Chrome or Edge for hands-free voice, or type commands below."
      );
      setCoreStatus("STANDBY");
      return;
    }

    // Avoid duplicate start
    if (ringBufferRef.current?.isRunning() && recognitionRef.current) {
      setListeningActive(true);
      if (!isSpeakingRef.current) setCoreStatus("LISTENING");
      return;
    }

    try {
      const ring = new LiveAudioRingBuffer();
      await ring.start(undefined, 5);
      ringBufferRef.current = ring;
      setMicAnalyser(ring.getAnalyser());

      const win = window as unknown as {
        SpeechRecognition?: new () => SpeechRecognitionLike;
        webkitSpeechRecognition?: new () => SpeechRecognitionLike;
      };
      const RecognitionCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      if (!RecognitionCtor) throw new Error("SpeechRecognition unsupported.");

      const recognition = new RecognitionCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = languageRef.current === "ta-IN" ? "ta-IN" : "en-IN";

      recognition.onresult = (event) => {
        if (isSpeakingRef.current || privacyMutedRef.current) return;
        let interim = "";
        let sawFinal = false;
        for (let i = event.resultIndex; i < event.results.length; i++) {
          const phrase = event.results[i][0].transcript;
          if (event.results[i].isFinal) {
            sawFinal = true;
            handleRecognizedUtterance(phrase);
          } else {
            interim += phrase;
          }
        }
        const cleanInterim = interim.trim();
        if (cleanInterim && !sawFinal) {
          setLastHeardSpeech(cleanInterim);
          latestInterimRef.current = cleanInterim;
          // Auto-detect end of speech even if Chrome hesitates to mark a phrase as final
          window.clearTimeout(interimCommitTimerRef.current);
          if (awakeForCommandRef.current || matchesWakePhrase(cleanInterim).matched) {
            interimCommitTimerRef.current = window.setTimeout(() => {
              const pending = latestInterimRef.current.trim();
              if (pending && !isSpeakingRef.current && !privacyMutedRef.current) {
                handleRecognizedUtterance(pending);
              }
            }, INTERIM_SILENCE_COMMIT_MS);
          }
        }
      };

      recognition.onerror = (ev) => {
        if (ev.error === "no-speech" || ev.error === "aborted") {
          return;
        }
        if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
          setMicPermissionHint(
            "Microphone permission denied. Allow microphone access in browser settings and tap the core."
          );
          listeningDesiredRef.current = false;
          stopContinuousListening();
          return;
        }
        if (ev.error === "audio-capture") {
          setMicPermissionHint("No working microphone was detected. Check your audio input device.");
          return;
        }
        if (ev.error === "network") {
          setSpeechError("Speech recognition network error. Check your internet connection or type below.");
          return;
        }
        setSpeechError(`Speech recognition error (${ev.error}).`);
      };

      recognition.onend = () => {
        if (
          listeningDesiredRef.current &&
          !privacyMutedRef.current &&
          !isSpeakingRef.current &&
          !recognitionPausedForSpeechRef.current &&
          recognitionRef.current === recognition
        ) {
          // Commit any pending spoken question if the browser ended the session before isFinal
          const pending = latestInterimRef.current.trim();
          if (pending && (awakeForCommandRef.current || matchesWakePhrase(pending).matched)) {
            window.clearTimeout(interimCommitTimerRef.current);
            latestInterimRef.current = "";
            handleRecognizedUtterance(pending);
          }

          const tryRestart = (attempt: number) => {
            if (
              !listeningDesiredRef.current ||
              privacyMutedRef.current ||
              isSpeakingRef.current ||
              recognitionPausedForSpeechRef.current ||
              recognitionRef.current !== recognition
            ) {
              return;
            }
            try {
              recognition.start();
            } catch {
              if (attempt < 3) {
                window.setTimeout(() => tryRestart(attempt + 1), 400 * (attempt + 1));
              }
            }
          };
          window.setTimeout(() => tryRestart(0), 250);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
      setListeningActive(true);
      setCoreStatus(isSpeakingRef.current ? "SPEAKING" : "LISTENING");
    } catch (err) {
      stopContinuousListening();
      const msg = err instanceof Error ? err.message : "";
      if (
        msg.toLowerCase().includes("permission") ||
        msg.toLowerCase().includes("denied") ||
        msg.toLowerCase().includes("not allowed")
      ) {
        setMicPermissionHint("Tap the core to grant microphone permission for hands-free listening.");
      } else {
        setMicPermissionHint(msg || "Tap the core to activate hands-free listening.");
      }
      setCoreStatus("STANDBY");
    }
  }, [
    capabilities.hasMediaDevices,
    capabilities.hasSpeechRecognition,
    handleRecognizedUtterance,
    stopContinuousListening,
  ]);

  // Automatically attempt hands-free listening on load
  useEffect(() => {
    if (autoStartAttemptedRef.current) return;
    autoStartAttemptedRef.current = true;
    void startContinuousListening();
  }, [startContinuousListening]);

  // Unlock Web Audio + pre-load browser male voices on every early user gesture so autoplay never blocks replies
  useEffect(() => {
    const unlockAudioOnGesture = () => {
      speechEngineRef.current?.unlock();
      if (
        listeningDesiredRef.current &&
        !privacyMutedRef.current &&
        !ringBufferRef.current?.isRunning() &&
        capabilities.hasSpeechRecognition &&
        activeTabRef.current !== "voice"
      ) {
        void startContinuousListening();
      }
    };
    window.addEventListener("pointerdown", unlockAudioOnGesture, { passive: true });
    window.addEventListener("keydown", unlockAudioOnGesture, { passive: true });
    const handleVisibility = () => {
      if (
        document.visibilityState === "visible" &&
        listeningDesiredRef.current &&
        !privacyMutedRef.current &&
        activeTabRef.current !== "voice" &&
        !isSpeakingRef.current
      ) {
        if (!ringBufferRef.current?.isRunning()) {
          void startContinuousListening();
        } else if (recognitionRef.current) {
          try {
            recognitionRef.current.start();
          } catch {
            // already running
          }
        }
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.removeEventListener("pointerdown", unlockAudioOnGesture);
      window.removeEventListener("keydown", unlockAudioOnGesture);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [capabilities.hasSpeechRecognition, startContinuousListening]);

  // Switch SpeechRecognition language live when changed
  useEffect(() => {
    if (recognitionRef.current) {
      recognitionRef.current.lang = language === "ta-IN" ? "ta-IN" : "en-IN";
      try {
        recognitionRef.current.stop(); // onend auto-restarts with new language
      } catch {
        // ignore
      }
    }
  }, [language]);

  // Pause hands-free mic when inside Voice ID enrollment tab to prevent device conflict
  useEffect(() => {
    if (activeTab === "voice") {
      stopContinuousListening();
    } else if (listeningDesiredRef.current && !privacyMutedRef.current) {
      void startContinuousListening();
    }
  }, [activeTab, startContinuousListening, stopContinuousListening]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopContinuousListening();
      stopSpeaking();
    };
  }, [stopContinuousListening, stopSpeaking]);

  const togglePrivacyMute = useCallback(() => {
    if (!privacyMutedRef.current) {
      setIsPrivacyMuted(true);
      privacyMutedRef.current = true;
      listeningDesiredRef.current = false;
      setPendingSpeech(null);
      stopSpeaking();
      stopContinuousListening();
      setLiveCaption("Microphone muted for privacy.");
    } else {
      setIsPrivacyMuted(false);
      privacyMutedRef.current = false;
      listeningDesiredRef.current = true;
      setLiveCaption("");
      void startContinuousListening();
    }
  }, [startContinuousListening, stopContinuousListening, stopSpeaking]);

  const handleCoreClick = useCallback(() => {
    if (isSpeakingRef.current) {
      stopSpeaking();
      return;
    }
    if (privacyMutedRef.current) {
      togglePrivacyMute();
      return;
    }
    if (!ringBufferRef.current?.isRunning()) {
      listeningDesiredRef.current = true;
      void startContinuousListening();
      return;
    }
    togglePrivacyMute();
  }, [startContinuousListening, stopSpeaking, togglePrivacyMute]);

  const handleTypedCommand = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commandInput.trim() || chatBusy) return;
    speechEngineRef.current?.unlock();
    const text = commandInput.trim();
    setCommandInput("");
    setLiveCaption(text);
    await sendToAssistant(text, {
      source: "text",
      verificationStatus: isUnlocked
        ? unlockMethod === "pin"
          ? "pin"
          : "verified"
        : isLikelyPersonalCommand(text)
          ? "unverified"
          : "public",
      allowPrivate: isUnlocked,
    });
  };

  // Voice enrollment handlers
  const handleSaveSample = async (
    phrase: string,
    lang: "en-IN" | "ta-IN",
    blob: Blob,
    ownerName: string,
    threshold: number
  ) => {
    const vector = await decodeBlobToAcousticVector(blob);
    if (!vector) {
      throw new Error("Not enough clear speech detected. Speak clearly for 2–5 seconds.");
    }

    const record = await saveVoiceSample(
      {
        id: makeId(),
        phrase,
        language: lang,
        createdAt: Date.now(),
        durationSec: vector.durationSec,
        qualityScore: vector.qualityScore,
        mimeType: blob.type || "audio/webm",
        vector,
      },
      blob
    );

    const updatedSamples = [...samples, record];
    setSamples(updatedSamples);

    const now = Date.now();
    const meta: VoiceProfileMeta = {
      ownerName,
      enrolledAt: profile?.enrolledAt || now,
      updatedAt: now,
      consentAcceptedAt: profile?.consentAcceptedAt || now,
      threshold,
      sampleCount: updatedSamples.length,
    };
    await saveVoiceProfileMeta(meta);
    setProfile(meta);
    grantUnlockedSession("voice");
  };

  const handleUpdateSettings = async (ownerName: string, threshold: number) => {
    if (!profile) return;
    const updated: VoiceProfileMeta = { ...profile, ownerName, threshold, updatedAt: Date.now() };
    await saveVoiceProfileMeta(updated);
    setProfile(updated);
  };

  const handleDeleteSample = (id: string) => {
    const execute = async () => {
      await deleteVoiceSample(id);
      const next = samples.filter((s) => s.id !== id);
      setSamples(next);
      if (profile) {
        const meta = { ...profile, sampleCount: next.length, updatedAt: Date.now() };
        await saveVoiceProfileMeta(meta);
        setProfile(meta);
      }
      if (next.length === 0) lockSessionNow();
    };

    if (hasPin && !isUnlocked) {
      openPinFlow("confirm", "Enter your PIN to delete a saved voice sample.", execute);
    } else {
      void execute();
    }
  };

  const handleDeleteAllAndReset = () => {
    const execute = async () => {
      await deleteAllVoiceSamples();
      setSamples([]);
      setProfile(null);
      setLastVerification(null);
      lockSessionNow();
    };

    if (hasPin) {
      openPinFlow("confirm", "Confirm your owner PIN to delete all voice samples and re-enroll.", execute);
    } else {
      void execute();
    }
  };

  const lastAssistantReply = [...messages]
    .reverse()
    .find((m) => m.role === "assistant")?.text;

  const micStatus: MicStatus =
    coreStatus === "VERIFYING"
      ? "Verifying"
      : isPrivacyMuted ||
          (!listeningActive && Boolean(micPermissionHint)) ||
          (samples.length > 0 && lastVerification !== null && !lastVerification.verified && !lastVerification.unavailable && !isUnlocked)
        ? "Locked"
        : listeningActive && !isPrivacyMuted
          ? "Listening"
          : "Ready";

  const captionText =
    liveCaption ||
    micPermissionHint ||
    (isPrivacyMuted
      ? "Privacy mode active · Microphone is off"
      : listeningActive
        ? samples.length > 0
          ? 'Say "Hello JARVIS" or "Hey JARVIS"'
          : 'Say "Hello JARVIS" · Enroll Voice ID to lock private commands'
        : lastAssistantReply || "");

  return (
    <div className="relative min-h-screen w-full jarvis-void-bg jarvis-hud-scanline text-slate-100 flex flex-col overflow-hidden">
      {/* Subtle Holographic Corner Brackets */}
      <div aria-hidden="true" className="pointer-events-none fixed inset-3 sm:inset-5 z-10">
        <span className="absolute top-0 left-0 w-5 h-5 border-t border-l border-sky-400/25" />
        <span className="absolute top-0 right-0 w-5 h-5 border-t border-r border-sky-400/25" />
        <span className="absolute bottom-0 left-0 w-5 h-5 border-b border-l border-sky-400/25" />
        <span className="absolute bottom-0 right-0 w-5 h-5 border-b border-r border-sky-400/25" />
      </div>

      {/* Ultra-minimal Floating Top HUD Strip */}
      <header className="relative z-30 w-full px-5 sm:px-8 h-16 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={() => setActiveTab("assistant")}
          className="font-display text-lg sm:text-xl font-semibold tracking-[0.28em] text-sky-200 whitespace-nowrap shrink-0 cursor-pointer hover:text-cyan-200 transition-colors"
        >
          JARVIS
        </button>

        <nav className="flex items-center gap-4 sm:gap-7 overflow-x-auto">
          {(
            [
              { id: "study", label: "Study" },
              { id: "vault", label: "Vault" },
              { id: "voice", label: "Voice ID" },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(activeTab === item.id ? "assistant" : item.id)}
              className={`py-1 text-xs sm:text-sm tracking-wide font-medium transition-colors whitespace-nowrap shrink-0 border-b cursor-pointer ${
                activeTab === item.id
                  ? "text-cyan-200 border-cyan-400"
                  : "text-slate-400 border-transparent hover:text-sky-200"
              }`}
            >
              {item.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setHistoryOpen(true)}
            aria-label="Open conversation history"
            className="inline-flex items-center gap-1.5 py-1 text-xs sm:text-sm tracking-wide font-medium text-slate-400 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <History className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">History</span>
          </button>
        </nav>

        <div className="shrink-0">
          {isUnlocked ? (
            <button
              type="button"
              onClick={lockSessionNow}
              className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-md border border-sky-400/35 text-xs font-mono text-sky-200 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Unlock className="w-3.5 h-3.5" />
              <UnlockTimer until={unlockedUntil} />
            </button>
          ) : (
            <button
              type="button"
              onClick={() =>
                hasPin
                  ? openPinFlow("unlock", "Enter your owner PIN to unlock private access.", () => {
                      grantUnlockedSession("pin");
                    })
                  : openPinFlow("setup", "Create a fallback PIN to protect private data and voice settings.", () => {
                      setHasPin(true);
                      grantUnlockedSession("pin");
                    })
              }
              className="inline-flex items-center gap-1.5 py-1.5 px-3 rounded-md border border-sky-500/25 text-xs font-medium text-sky-200 hover:border-sky-400/55 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {hasPin ? <KeyRound className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{hasPin ? "PIN" : "Set PIN"}</span>
            </button>
          )}
        </div>
      </header>

      {/* Main Stage */}
      {activeTab === "assistant" ? (
        <main className="relative z-20 flex-1 flex flex-col items-center justify-between px-4 sm:px-8 pb-6 sm:pb-8">
          {/* Center monumental AI core */}
          <div className="flex-1 w-full flex flex-col items-center justify-center max-w-6xl mx-auto">
            <VoiceVisualizer
              status={coreStatus}
              micAnalyser={micAnalyser}
              ttsAnalyser={ttsAnalyser}
              speechPulseRef={speechPulseRef}
              muted={isPrivacyMuted}
              onCenterClick={handleCoreClick}
            />

            {/* Floating minimal caption beneath the core */}
            <div className="w-full max-w-2xl min-h-[76px] px-4 text-center flex flex-col items-center justify-start gap-2">
              {coreStatus === "SPEAKING" && (
                <div
                  role="status"
                  aria-live="polite"
                  className="inline-flex items-center gap-2 text-xs font-mono tracking-[0.22em] text-cyan-300"
                >
                  <span className="inline-flex items-end gap-0.5 h-3.5" aria-hidden="true">
                    {[0, 120, 240, 80, 180].map((delay, i) => (
                      <span
                        key={i}
                        className="w-[2px] h-full rounded-full bg-cyan-300 jarvis-eq-bar"
                        style={{ animationDelay: `${delay}ms` }}
                      />
                    ))}
                  </span>
                  <span>SPEAKING</span>
                </div>
              )}
              {lastHeardSpeech && coreStatus !== "SPEAKING" && (
                <p className="text-xs font-mono text-sky-400/75 truncate max-w-full">
                  You: &ldquo;{lastHeardSpeech}&rdquo;
                </p>
              )}
              {captionText && (
                <p
                  aria-live="polite"
                  className="text-sm sm:text-base text-slate-200/90 leading-relaxed jarvis-fade-in break-words whitespace-pre-wrap max-h-[28vh] overflow-y-auto px-2"
                >
                  {captionText}
                </p>
              )}
              {speechError && (
                <div role="alert" className="flex flex-wrap items-center justify-center gap-2 text-xs text-amber-300/95">
                  <span>{speechError}</span>
                  {autoplayBlocked && (
                    <button
                      type="button"
                      onClick={() => void handleReplayVoice()}
                      className="inline-flex items-center gap-1 py-1 px-2.5 rounded-full border border-amber-400/60 bg-amber-500/15 text-amber-100 hover:bg-amber-500/25 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Volume2 className="w-3 h-3" />
                      <span>Tap to Play</span>
                    </button>
                  )}
                </div>
              )}
              <div
                role="status"
                aria-live="polite"
                className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[11px] font-mono tracking-wider text-slate-400"
              >
                <span
                  className={
                    micStatus === "Listening"
                      ? "text-cyan-300"
                      : micStatus === "Verifying"
                        ? "text-sky-200"
                        : micStatus === "Locked"
                          ? "text-rose-300"
                          : "text-sky-400/80"
                  }
                >
                  Mic: {micStatus}
                </span>
                <span aria-hidden="true">·</span>
                {lastVerification && !lastVerification.unavailable ? (
                  <span className={lastVerification.verified ? "text-sky-300" : "text-amber-300"}>
                    {lastVerification.verified
                      ? `Owner Verified · ${Math.round(lastVerification.score * 100)}%`
                      : `Unknown Speaker · ${Math.round(lastVerification.score * 100)}%`}
                  </span>
                ) : !capabilities.hasAudioContext || !capabilities.hasMediaRecorder || !capabilities.hasMediaDevices ? (
                  <span className="text-amber-300/90">Voice verification unavailable in this browser</span>
                ) : samples.length === 0 ? (
                  <span>Voice ID not enrolled</span>
                ) : (
                  <span className="text-sky-400/75">
                    {isUnlocked ? "Private access unlocked" : "Private access locked"}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Minimal Bottom Holographic Control Bar */}
          <div className="w-full max-w-2xl mx-auto flex flex-col items-center gap-3">
            {/* Silent command input hairline */}
            <form
              onSubmit={(e) => void handleTypedCommand(e)}
              className="w-full flex items-center gap-2 border-b border-sky-500/25 focus-within:border-cyan-400/70 pb-1.5 transition-colors"
            >
              <input
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder={
                  language === "ta-IN"
                    ? "தமிழ் அல்லது ஆங்கிலத்தில் கட்டளையை தட்டச்சு செய்க..."
                    : "Ask or type a command silently..."
                }
                className="flex-1 min-w-0 bg-transparent px-1 py-1.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!commandInput.trim() || chatBusy}
                aria-label="Send command"
                className="p-2 text-sky-300 hover:text-cyan-200 disabled:opacity-30 transition-colors cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>

            {/* Essential Privacy / Language / Audio controls */}
            <div className="flex flex-wrap items-center justify-center gap-4 text-xs">
              <button
                type="button"
                onClick={togglePrivacyMute}
                aria-pressed={isPrivacyMuted}
                className={`inline-flex items-center gap-2 py-2 px-4 rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isPrivacyMuted
                    ? "border-rose-500/50 bg-rose-500/12 text-rose-200 hover:bg-rose-500/20"
                    : "border-sky-400/35 bg-sky-500/8 text-sky-200 hover:border-cyan-300/60"
                }`}
              >
                {isPrivacyMuted ? (
                  <>
                    <MicOff className="w-3.5 h-3.5" />
                    <span>Privacy Mute On</span>
                  </>
                ) : (
                  <>
                    <Mic className="w-3.5 h-3.5" />
                    <span>Mute Mic</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => {
                  if (voiceReplyEnabled) {
                    stopSpeaking();
                  } else {
                    speechEngineRef.current?.unlock();
                  }
                  setVoiceReplyEnabled((v) => !v);
                }}
                aria-label={voiceReplyEnabled ? "Mute speaker" : "Unmute speaker"}
                className={`inline-flex items-center gap-1.5 py-2 px-3 rounded-full border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  voiceReplyEnabled
                    ? "border-slate-800 text-slate-300 hover:border-sky-500/40 hover:text-sky-200"
                    : "border-amber-500/45 bg-amber-500/10 text-amber-200 hover:bg-amber-500/20"
                }`}
              >
                {voiceReplyEnabled ? (
                  <Volume2 className="w-3.5 h-3.5" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5" />
                )}
                <span>{voiceReplyEnabled ? "Speaker On" : "Speaker Muted"}</span>
              </button>

              {(hasReplayableSpeech || Boolean(lastAssistantReply)) && (
                <button
                  type="button"
                  onClick={() => void handleReplayVoice()}
                  aria-label="Replay last spoken response"
                  className="inline-flex items-center gap-1.5 py-2 px-3 rounded-full border border-sky-500/30 text-sky-200 hover:border-cyan-300/60 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Replay Voice</span>
                </button>
              )}

              <select
                aria-label="Speech recognition language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as LanguageMode)}
                className="py-2 px-3 rounded-full bg-transparent border border-slate-800 text-slate-300 hover:border-sky-500/40 focus:outline-none focus:border-sky-400 cursor-pointer"
              >
                <option value="auto" className="bg-[#040912]">Auto · EN / தமிழ்</option>
                <option value="en-IN" className="bg-[#040912]">English</option>
                <option value="ta-IN" className="bg-[#040912]">தமிழ்</option>
              </select>
            </div>
          </div>
        </main>
      ) : (
        <main className="relative z-20 flex-1 w-full max-w-6xl mx-auto px-5 sm:px-8 py-6 pb-12 jarvis-fade-in overflow-y-auto">
          <button
            type="button"
            onClick={() => setActiveTab("assistant")}
            className="mb-6 inline-flex items-center gap-2 text-xs font-mono tracking-wider text-sky-400 hover:text-cyan-200 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>RETURN TO CORE</span>
          </button>

          {activeTab === "study" && (
            <StudyAssistantPanel
              language={language}
              initialTopic={studyInitialTopic}
              onSpeak={(text, lang) => {
                speechEngineRef.current?.unlock();
                void speakText(text, lang, true, `study-${makeId()}`);
              }}
            />
          )}

          {activeTab === "vault" && (
            <VaultPanel
              isUnlocked={isUnlocked}
              items={vaultItems}
              hasEnrolledVoice={samples.length > 0}
              onAddItem={addVaultItemInternal}
              onToggleGoal={async (id) => {
                const target = vaultItems.find((i) => i.id === id);
                if (!target) return;
                const updated = { ...target, completed: !target.completed };
                await saveVaultItem(updated);
                setVaultItems((prev) => prev.map((i) => (i.id === id ? updated : i)));
              }}
              onDeleteItem={async (id) => {
                await deleteVaultItem(id);
                setVaultItems((prev) => prev.filter((i) => i.id !== id));
              }}
              onRequestPinUnlock={() =>
                hasPin
                  ? openPinFlow("unlock", "Enter your owner PIN to open your Personal Vault.", () =>
                      grantUnlockedSession("pin")
                    )
                  : openPinFlow("setup", "Create a fallback PIN to protect your Personal Vault.", () => {
                      setHasPin(true);
                      grantUnlockedSession("pin");
                    })
              }
              onRequestVoiceVerify={() => {
                setActiveTab("assistant");
                setIsPrivacyMuted(false);
                privacyMutedRef.current = false;
                listeningDesiredRef.current = true;
                setLiveCaption('Say "Hey JARVIS" to verify your voice.');
                void startContinuousListening();
              }}
              onLockNow={lockSessionNow}
            />
          )}

          {activeTab === "voice" && (
            <VoiceEnrollmentPanel
              capabilities={capabilities}
              profile={profile}
              samples={samples}
              isUnlocked={isUnlocked}
              hasPin={hasPin}
              onSaveSample={handleSaveSample}
              onUpdateSettings={handleUpdateSettings}
              onDeleteSample={handleDeleteSample}
              onDeleteAllAndReset={handleDeleteAllAndReset}
              onSetupOrChangePin={() =>
                hasPin
                  ? openPinFlow("confirm", "Verify your current PIN before changing it.", () => {
                      openPinFlow("setup", "Choose a new 4 to 6 digit owner PIN.", () => {
                        setHasPin(true);
                      });
                    })
                  : openPinFlow("setup", "Create a 4 to 6 digit fallback PIN for sensitive actions.", () => {
                      setHasPin(true);
                    })
              }
              onVerificationResult={(result) => {
                setLastVerification(result);
                if (result.verified) {
                  grantUnlockedSession("voice");
                }
              }}
            />
          )}
        </main>
      )}

      {/* Slide-over Holographic Conversation History Drawer */}
      {historyOpen && (
        <div className="fixed inset-0 z-40 flex justify-end bg-black/70 backdrop-blur-sm">
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Conversation history"
            className="w-full max-w-lg h-full bg-[#03070e]/95 border-l border-sky-500/20 flex flex-col p-4 sm:p-5 jarvis-fade-in"
          >
            <div className="flex items-center justify-between pb-3 mb-2 border-b border-slate-800/80">
              <span className="font-display text-sm tracking-[0.2em] text-sky-200 uppercase">
                Conversation Log
              </span>
              <button
                type="button"
                onClick={() => setHistoryOpen(false)}
                aria-label="Close history"
                className="p-1.5 rounded-md text-slate-400 hover:text-white hover:bg-slate-800/60 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 min-h-0">
              <ChatPanel
                messages={messages}
                busy={chatBusy}
                language={language}
                onSend={(text) => {
                  speechEngineRef.current?.unlock();
                  return sendToAssistant(text, {
                    source: "text",
                    verificationStatus: isUnlocked
                      ? unlockMethod === "pin"
                        ? "pin"
                        : "verified"
                      : isLikelyPersonalCommand(text)
                        ? "unverified"
                        : "public",
                    allowPrivate: isUnlocked,
                  });
                }}
                onSpeak={(text, lang) => {
                  speechEngineRef.current?.unlock();
                  void speakText(text, lang, true);
                }}
                onClear={() => {
                  stopSpeaking();
                  setPendingSpeech(null);
                  clearChatHistory();
                  setMessages([]);
                  setLiveCaption("");
                  setHasReplayableSpeech(false);
                }}
              />
            </div>
          </div>
        </div>
      )}

      <PinModal
        open={pinModalOpen}
        mode={pinModalMode}
        reason={pinModalReason}
        onClose={() => {
          setPinModalOpen(false);
          pinSuccessActionRef.current = null;
        }}
        onSuccess={() => {
          const action = pinSuccessActionRef.current;
          pinSuccessActionRef.current = null;
          setPinModalOpen(false);
          if (action) void action();
        }}
      />
    </div>
  );
}
