export type CoreStatus = "STANDBY" | "LISTENING" | "VERIFYING" | "THINKING" | "SPEAKING";

export type MicStatus = "Ready" | "Listening" | "Verifying" | "Locked";

export type LanguageMode = "auto" | "en-IN" | "ta-IN";

export type AppTab = "assistant" | "study" | "vault" | "voice";

export type VaultCategory = "note" | "reminder" | "goal";

export interface VaultItem {
  id: string;
  category: VaultCategory;
  content: string;
  due?: string;
  completed?: boolean;
  createdAt: number;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  timestamp: number;
  language?: "en-US" | "ta-IN";
  source?: "voice" | "text";
  verification?: {
    status: "verified" | "unverified" | "pin" | "public" | "unavailable";
    score?: number;
  };
}

export interface AcousticVector {
  /** Combined L2-normalized embedding (20 MFCC means + 20 MFCC stds + spectral + pitch descriptors) */
  vector: number[];
  /** Mean pitch F0 in Hz (0 if unvoiced) */
  meanPitchHz: number;
  /** Pitch standard deviation in Hz */
  pitchStdHz: number;
  /** Mean spectral centroid in Hz */
  spectralCentroidHz: number;
  /** Mean zero-crossing rate */
  zcr: number;
  /** Voiced frame count used to build this template */
  voicedFrames: number;
  /** Duration of analyzed audio in seconds */
  durationSec: number;
  /** Estimated SNR / signal clarity score 0..1 */
  qualityScore: number;
}

export interface VoiceSampleRecord {
  id: string;
  phrase: string;
  language: "en-IN" | "ta-IN";
  createdAt: number;
  durationSec: number;
  qualityScore: number;
  mimeType: string;
  vector: AcousticVector;
  /** AES-GCM encrypted audio bytes stored exclusively in IndexedDB */
  encryptedAudio?: ArrayBuffer;
  iv?: Uint8Array;
}

export interface VoiceProfileMeta {
  ownerName: string;
  enrolledAt: number;
  updatedAt: number;
  consentAcceptedAt: number;
  threshold: number; // 0.55 - 0.90 cosine threshold
  sampleCount: number;
}

export interface VerificationResult {
  verified: boolean;
  score: number; // 0..1 composite similarity
  cosineScore: number;
  pitchMatchScore: number;
  threshold: number;
  reason: string;
  timestamp: number;
  unavailable?: boolean;
}

export interface StudyFlashcard {
  question: string;
  answer: string;
  hint?: string;
}

export interface StudyQuizQuestion {
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface StudyResult {
  mode: "explain" | "flashcards" | "quiz" | "summary";
  title: string;
  spokenIntro: string;
  speechLang: "en-US" | "ta-IN";
  explanation?: string;
  keyPoints?: string[];
  example?: string;
  flashcards?: StudyFlashcard[];
  quiz?: StudyQuizQuestion[];
}

export interface BrowserCapabilities {
  hasMediaDevices: boolean;
  hasAudioContext: boolean;
  hasMediaRecorder: boolean;
  hasSpeechRecognition: boolean;
  hasSpeechSynthesis: boolean;
  hasSubtleCrypto: boolean;
  hasIndexedDB: boolean;
}
