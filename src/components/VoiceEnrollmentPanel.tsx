import { useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  Mic,
  Play,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
} from "lucide-react";
import {
  decodeBlobToAcousticVector,
  verifySpeakerAgainstSamples,
} from "../lib/audioEngine";
import { decryptSampleAudioBlob } from "../lib/secureStore";
import type {
  BrowserCapabilities,
  VerificationResult,
  VoiceProfileMeta,
  VoiceSampleRecord,
} from "../types";

interface VoiceEnrollmentPanelProps {
  capabilities: BrowserCapabilities;
  profile: VoiceProfileMeta | null;
  samples: VoiceSampleRecord[];
  isUnlocked: boolean;
  hasPin: boolean;
  onSaveSample: (
    phrase: string,
    language: "en-IN" | "ta-IN",
    blob: Blob,
    ownerName: string,
    threshold: number
  ) => Promise<void>;
  onUpdateSettings: (ownerName: string, threshold: number) => Promise<void>;
  onDeleteSample: (id: string) => void;
  onDeleteAllAndReset: () => void;
  onSetupOrChangePin: () => void;
  onVerificationResult: (result: VerificationResult) => void;
}

const ENROLL_PROMPTS: Array<{ text: string; lang: "en-IN" | "ta-IN"; label: string }> = [
  {
    label: "Sample 1 · English Wake Phrase",
    lang: "en-IN",
    text: "Hey JARVIS, unlock my personal workspace.",
  },
  {
    label: "Sample 2 · English Natural Speech",
    lang: "en-IN",
    text: "Please check my study reminders and schedule for today.",
  },
  {
    label: "Sample 3 · English Command",
    lang: "en-IN",
    text: "My voice is my personal key, keep my notes private.",
  },
  {
    label: "Sample 4 · தமிழ் (Tamil Wake Phrase)",
    lang: "ta-IN",
    text: "ஹே ஜார்விஸ், என் தனிப்பட்ட குறிப்புகளைத் திற.",
  },
  {
    label: "Sample 5 · தமிழ் (Tamil Natural Speech)",
    lang: "ta-IN",
    text: "இன்றைய என் படிப்புத் திட்டத்தையும் நினைவூட்டல்களையும் கூறு.",
  },
];

export function VoiceEnrollmentPanel({
  capabilities,
  profile,
  samples,
  isUnlocked,
  hasPin,
  onSaveSample,
  onUpdateSettings,
  onDeleteSample,
  onDeleteAllAndReset,
  onSetupOrChangePin,
  onVerificationResult,
}: VoiceEnrollmentPanelProps) {
  const [consent, setConsent] = useState(Boolean(profile?.consentAcceptedAt));
  const [ownerName, setOwnerName] = useState(
    profile?.ownerName && profile.ownerName.trim().toLowerCase() !== "owner"
      ? profile.ownerName
      : "Harish"
  );
  const [threshold, setThreshold] = useState(profile?.threshold ?? 0.76);
  const [selectedPromptIdx, setSelectedPromptIdx] = useState(() =>
    Math.min(samples.length, ENROLL_PROMPTS.length - 1)
  );
  const [recordingMode, setRecordingMode] = useState<"idle" | "enroll" | "test">("idle");
  const [elapsedSec, setElapsedSec] = useState(0);
  const [level, setLevel] = useState(0);
  const [statusMessage, setStatusMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [lastTest, setLastTest] = useState<VerificationResult | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number>(0);
  const timerRef = useRef<number>(0);
  const chunksRef = useRef<Blob[]>([]);

  useEffect(() => {
    if (profile) {
      const normalized = profile.ownerName?.trim();
      setOwnerName(normalized && normalized.toLowerCase() !== "owner" ? normalized : "Harish");
      setThreshold(profile.threshold);
      if (profile.consentAcceptedAt) setConsent(true);
    }
  }, [profile]);

  useEffect(() => {
    return () => {
      cleanupRecording();
    };
  }, []);

  const canEnroll =
    capabilities.hasMediaDevices &&
    capabilities.hasMediaRecorder &&
    capabilities.hasAudioContext;

  function cleanupRecording() {
    window.clearInterval(timerRef.current);
    cancelAnimationFrame(rafRef.current);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) track.stop();
      streamRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setLevel(0);
  }

  const startRecording = async (mode: "enroll" | "test") => {
    if (!canEnroll) {
      setErrorMessage("Audio recording or Web Audio API is unavailable in this browser.");
      return;
    }
    if (mode === "enroll" && !consent) {
      setErrorMessage("Please check the consent box before recording voice samples.");
      return;
    }

    setErrorMessage("");
    setStatusMessage("");
    chunksRef.current = [];

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: false, // Keep natural vocal characteristics for enrollment
        },
      });
      streamRef.current = stream;

      // Live level meter
      const ctx = new AudioContext();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      src.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);
      const tickMeter = () => {
        analyser.getByteTimeDomainData(data);
        let sumSq = 0;
        for (let i = 0; i < data.length; i++) {
          const v = (data[i] - 128) / 128;
          sumSq += v * v;
        }
        setLevel(Math.min(1, Math.sqrt(sumSq / data.length) * 4));
        rafRef.current = requestAnimationFrame(tickMeter);
      };
      rafRef.current = requestAnimationFrame(tickMeter);

      const preferredMime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
        ? "audio/webm;codecs=opus"
        : MediaRecorder.isTypeSupported("audio/webm")
          ? "audio/webm"
          : "";
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorderRef.current = recorder;
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        cleanupRecording();
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || "audio/webm",
        });
        setRecordingMode("idle");
        setElapsedSec(0);

        if (blob.size < 1024) {
          setErrorMessage("Recording was too short. Please speak clearly for 2–5 seconds.");
          return;
        }

        if (mode === "enroll") {
          setStatusMessage("Extracting acoustic voiceprint features...");
          try {
            const prompt = ENROLL_PROMPTS[selectedPromptIdx];
            await onSaveSample(
              prompt.text,
              prompt.lang,
              blob,
              ownerName.trim() || "Owner",
              threshold
            );
            setStatusMessage("Voice sample encrypted and saved locally on this device.");
            setSelectedPromptIdx((prev) => Math.min(prev + 1, ENROLL_PROMPTS.length - 1));
          } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Could not analyze voice sample.");
            setStatusMessage("");
          }
        } else {
          setStatusMessage("Comparing voice against enrolled samples...");
          try {
            const vec = await decodeBlobToAcousticVector(blob);
            if (!vec) {
              setErrorMessage("Not enough clear speech detected. Try speaking closer to the mic.");
              setStatusMessage("");
              return;
            }
            const res = verifySpeakerAgainstSamples(vec, samples, threshold);
            setLastTest(res);
            onVerificationResult(res);
            setStatusMessage("");
          } catch (err) {
            setErrorMessage(err instanceof Error ? err.message : "Speaker verification failed.");
            setStatusMessage("");
          }
        }
      };

      recorder.start(100);
      setRecordingMode(mode);
      setElapsedSec(0);
      const started = Date.now();
      timerRef.current = window.setInterval(() => {
        const secs = (Date.now() - started) / 1000;
        setElapsedSec(secs);
        if (secs >= 6.5) {
          recorderRef.current?.stop();
        }
      }, 100);
    } catch (err) {
      cleanupRecording();
      setRecordingMode("idle");
      const msg = err instanceof Error ? err.message : "Microphone permission denied.";
      setErrorMessage(
        msg.toLowerCase().includes("permission") || msg.toLowerCase().includes("denied")
          ? "Microphone permission was denied. Allow microphone access in your browser settings and try again."
          : msg
      );
    }
  };

  const stopRecording = () => {
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      recorderRef.current.stop();
    }
  };

  const playSample = async (sample: VoiceSampleRecord) => {
    if (!isUnlocked) {
      setErrorMessage("Unlock your session with voice verification or PIN to play back saved samples.");
      return;
    }
    setPlayingId(sample.id);
    try {
      const blob = await decryptSampleAudioBlob(sample);
      if (!blob) {
        setErrorMessage("Encrypted sample audio is unavailable on this browser.");
        setPlayingId(null);
        return;
      }
      const url = URL.createObjectURL(blob);
      const audio = new Audio(url);
      audio.onended = () => {
        URL.revokeObjectURL(url);
        setPlayingId(null);
      };
      audio.onerror = () => {
        URL.revokeObjectURL(url);
        setPlayingId(null);
      };
      await audio.play();
    } catch {
      setPlayingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-100">
            Voice Security &amp; Enrollment
          </h2>
          <p className="mt-1 text-sm text-slate-400">
            {samples.length} sample{samples.length === 1 ? "" : "s"} enrolled · Stored AES-GCM encrypted locally on this device
          </p>
        </div>
        <button
          type="button"
          onClick={onSetupOrChangePin}
          className="inline-flex items-center gap-2 py-2 px-4 rounded-lg bg-[#0b1422] border border-sky-500/30 text-xs font-medium text-sky-200 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <KeyRound className="w-3.5 h-3.5" />
          {hasPin ? "Change Fallback PIN" : "Set Fallback PIN"}
        </button>
      </div>

      {/* Honest limitation & browser capability banner */}
      <div className="rounded-xl bg-[#070d16] border border-amber-500/25 p-4 flex items-start gap-3">
        <AlertTriangle className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
        <div className="text-xs text-slate-300 leading-relaxed space-y-1.5">
          <p className="font-medium text-amber-200">
            Important: On-device voice verification is a convenience layer, not perfect biometric security.
          </p>
          <p className="text-slate-400">
            Browser-based acoustic matching compares MFCC vocal-tract patterns, spectral balance, and pitch.
            Accuracy can drop with background noise, a different microphone, illness, or similar-sounding voices.
            Always configure a fallback PIN for sensitive actions.
          </p>
          {(!canEnroll || !capabilities.hasSpeechRecognition) && (
            <p className="text-amber-300">
              {!canEnroll
                ? "Speaker verification is unavailable in this browser (missing Web Audio or MediaRecorder). Use your PIN fallback to unlock private features."
                : "Continuous browser Speech Recognition is unavailable here. Use Chrome or Edge for hands-free 'Hey JARVIS' activation, or use typed commands and PIN unlock."}
            </p>
          )}
        </div>
      </div>

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Enrollment workflow */}
        <div className="lg:col-span-7 rounded-xl bg-[#070d16] border border-sky-500/15 p-6 space-y-5">
          <h3 className="font-display text-lg font-semibold text-slate-100">
            Enroll Voice Samples
          </h3>

          <div className="grid sm:grid-cols-2 gap-4">
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-400">Owner Name</span>
              <input
                type="text"
                value={ownerName}
                onChange={(e) => setOwnerName(e.target.value)}
                onBlur={() => {
                  if (profile) void onUpdateSettings(ownerName.trim() || "Owner", threshold);
                }}
                placeholder="Your name"
                className="w-full px-3.5 py-2 rounded-lg bg-[#040810] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
              />
            </label>

            <label className="block space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-400">Verification Strictness</span>
                <span className="font-mono text-sky-300">{Math.round(threshold * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.62}
                max={0.88}
                step={0.01}
                value={threshold}
                onChange={(e) => setThreshold(Number(e.target.value))}
                onMouseUp={() => {
                  if (profile) void onUpdateSettings(ownerName.trim() || "Owner", threshold);
                }}
                onTouchEnd={() => {
                  if (profile) void onUpdateSettings(ownerName.trim() || "Owner", threshold);
                }}
                className="w-full accent-sky-400 mt-2 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] font-mono text-slate-500">
                <span>Relaxed (62%)</span>
                <span>Strict (88%)</span>
              </div>
            </label>
          </div>

          {/* Explicit consent */}
          <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#040810] border border-slate-800 cursor-pointer">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
              className="mt-1 accent-sky-500 w-4 h-4 shrink-0"
            />
            <span className="text-xs text-slate-300 leading-relaxed">
              I consent to recording my voice samples for speaker verification. Samples are encrypted
              with a device-only key inside this browser&apos;s IndexedDB, never uploaded to any server,
              never shared publicly, and I can delete them anytime.
            </span>
          </label>

          {/* Prompt selector */}
          <div className="space-y-2">
            <span className="text-xs text-slate-400">Select Guided Phrase (record 3–5 for best accuracy)</span>
            <div className="grid gap-2">
              {ENROLL_PROMPTS.map((p, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setSelectedPromptIdx(idx)}
                  className={`text-left px-4 py-2.5 rounded-lg border transition-colors cursor-pointer ${
                    selectedPromptIdx === idx
                      ? "bg-sky-500/12 border-sky-400/45 text-slate-100"
                      : "bg-[#040810] border-slate-800/80 text-slate-400 hover:border-slate-700 hover:text-slate-200"
                  }`}
                >
                  <p className="text-[11px] font-mono text-sky-400/90">{p.label}</p>
                  <p className="text-sm mt-0.5">{p.text}</p>
                </button>
              ))}
            </div>
          </div>

          {/* Live recording meter & button */}
          <div className="flex flex-wrap items-center gap-4 pt-1">
            {recordingMode === "enroll" ? (
              <button
                type="button"
                onClick={stopRecording}
                className="inline-flex items-center gap-2 py-2.5 px-5 rounded-lg bg-rose-500 text-white text-sm font-semibold hover:bg-rose-400 transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                Stop Recording ({elapsedSec.toFixed(1)}s)
              </button>
            ) : (
              <button
                type="button"
                disabled={recordingMode !== "idle" || !consent || !canEnroll}
                onClick={() => void startRecording("enroll")}
                className="inline-flex items-center gap-2 py-2.5 px-5 rounded-lg bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <Mic className="w-4 h-4" />
                Record Sample
              </button>
            )}

            {recordingMode === "enroll" && (
              <div className="flex-1 min-w-[140px] h-2.5 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-sky-400 transition-all duration-75"
                  style={{ width: `${Math.max(8, Math.round(level * 100))}%` }}
                />
              </div>
            )}
          </div>

          {statusMessage && (
            <p className="text-xs text-sky-300">{statusMessage}</p>
          )}
          {errorMessage && (
            <p role="alert" className="text-xs text-rose-400">{errorMessage}</p>
          )}
        </div>

        {/* Live Test Bench & Enrolled Samples */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl bg-[#070d16] border border-sky-500/15 p-6 space-y-4">
            <h3 className="font-display text-lg font-semibold text-slate-100">
              Test Speaker Verification
            </h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              Speak naturally for 2–5 seconds to test how closely your voice matches the enrolled owner profile.
            </p>

            {recordingMode === "test" ? (
              <button
                type="button"
                onClick={stopRecording}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-amber-500 text-slate-950 text-sm font-semibold hover:bg-amber-400 transition-colors cursor-pointer"
              >
                <Square className="w-4 h-4 fill-current" />
                Finish &amp; Verify ({elapsedSec.toFixed(1)}s)
              </button>
            ) : (
              <button
                type="button"
                disabled={recordingMode !== "idle" || samples.length === 0 || !canEnroll}
                onClick={() => void startRecording("test")}
                className="w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-lg bg-[#0b1422] border border-sky-500/35 text-sky-200 text-sm font-medium hover:bg-sky-500/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4" />
                Run Live Voice Check
              </button>
            )}

            {recordingMode === "test" && (
              <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-amber-400 transition-all duration-75"
                  style={{ width: `${Math.max(8, Math.round(level * 100))}%` }}
                />
              </div>
            )}

            {lastTest && (
              <div
                className={`p-4 rounded-lg border text-xs space-y-2 ${
                  lastTest.verified
                    ? "bg-emerald-500/10 border-emerald-400/35 text-emerald-100"
                    : "bg-rose-500/10 border-rose-400/35 text-rose-100"
                }`}
              >
                <div className="flex items-center gap-2 font-semibold">
                  {lastTest.verified ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0" />
                  )}
                  <span>{lastTest.verified ? "Speaker Verified" : "Unknown / Rejected"}</span>
                </div>
                <p className="text-slate-300 leading-relaxed">{lastTest.reason}</p>
                <div className="grid grid-cols-3 gap-2 pt-1 font-mono text-[11px] text-slate-300">
                  <div>
                    <span className="text-slate-500 block">Composite</span>
                    {Math.round(lastTest.score * 100)}%
                  </div>
                  <div>
                    <span className="text-slate-500 block">Timbre</span>
                    {Math.round(lastTest.cosineScore * 100)}%
                  </div>
                  <div>
                    <span className="text-slate-500 block">Pitch</span>
                    {Math.round(lastTest.pitchMatchScore * 100)}%
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Saved samples list */}
          <div className="rounded-xl bg-[#070d16] border border-sky-500/15 p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="font-display text-base font-semibold text-slate-100">
                Saved Voice Samples ({samples.length})
              </h3>
              {samples.length > 0 && (
                <button
                  type="button"
                  onClick={onDeleteAllAndReset}
                  className="text-xs text-rose-400 hover:text-rose-300 font-medium cursor-pointer"
                >
                  Delete All &amp; Re-enroll
                </button>
              )}
            </div>

            {samples.length === 0 ? (
              <p className="text-xs text-slate-500">
                No samples enrolled yet. Record at least 3 samples on the left to enable speaker verification.
              </p>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {samples.map((s, idx) => (
                  <div key={s.id} className="py-3 flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs text-slate-200 truncate">{s.phrase}</p>
                      <div className="mt-1 flex items-center gap-2 text-[11px] font-mono text-slate-500">
                        <span>#{idx + 1}</span>
                        <span aria-hidden="true">·</span>
                        <span>{s.language === "ta-IN" ? "தமிழ்" : "EN"}</span>
                        <span aria-hidden="true">·</span>
                        <span>{s.durationSec.toFixed(1)}s</span>
                        <span aria-hidden="true">·</span>
                        <span>Clarity {Math.round(s.qualityScore * 100)}%</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void playSample(s)}
                        disabled={playingId === s.id}
                        aria-label="Play voice sample"
                        title={isUnlocked ? "Play sample" : "Unlock session to play sample"}
                        className="p-1.5 rounded text-slate-400 hover:text-sky-300 hover:bg-sky-500/10 disabled:opacity-40 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteSample(s.id)}
                        aria-label="Delete voice sample"
                        className="p-1.5 rounded text-slate-400 hover:text-rose-400 hover:bg-rose-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
