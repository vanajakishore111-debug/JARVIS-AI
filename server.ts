import "dotenv/config";
import express from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === "production";

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
  },
});

// Audio transcription and TTS models require v1beta.
const audioAi = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  apiVersion: "v1beta",
  httpOptions: {
    headers: { "User-Agent": "aistudio-build" },
  },
});

const ALLOWED_AUDIO_MIMES = new Set([
  "audio/webm",
  "audio/ogg",
  "audio/wav",
  "audio/mpeg",
  "audio/mp3",
  "audio/mp4",
  "audio/x-m4a",
]);

function normalizeError(err: unknown): { status: number; message: string } {
  const e = err as { status?: number; message?: string; code?: number };
  const status = typeof e?.status === "number" ? e.status : typeof e?.code === "number" ? e.code : 500;
  const raw = typeof e?.message === "string" ? e.message : "Request failed";

  if (status === 401 || status === 403 || raw.includes("API_KEY_INVALID") || raw.includes("PERMISSION_DENIED")) {
    return { status: 403, message: "Gemini API key is missing or unauthorized. Check Settings > Secrets." };
  }
  if (status === 429 || raw.includes("RESOURCE_EXHAUSTED")) {
    return { status: 429, message: "API quota exceeded. Please try again shortly." };
  }
  if (status === 404 || raw.includes("NOT_FOUND")) {
    return { status: 404, message: "Requested AI model endpoint was not found." };
  }
  return { status: status >= 400 && status < 600 ? status : 500, message: raw.slice(0, 260) };
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    const start = raw.indexOf("{");
    const end = raw.lastIndexOf("}");
    if (start !== -1 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1)) as T;
      } catch {
        return fallback;
      }
    }
    return fallback;
  }
}

function detectLanguageHint(text: string, preferred: string): "ta-IN" | "en-US" {
  if (preferred === "ta-IN") return "ta-IN";
  if (preferred === "en-IN" || preferred === "en-US") return "en-US";
  // Tamil Unicode block U+0B80..U+0BFF
  return /[\u0B80-\u0BFF]/.test(text) ? "ta-IN" : "en-US";
}

function isMathOrStemRequest(text: string): boolean {
  const mathPattern =
    /(\d\s*[+\-*/×÷^=%]\s*\d|=|\b(solve|calculate|compute|simplify|evaluate|factor|integrate|differentiate|derive|equation|algebra|quadratic|linear|fraction|percent|percentage|ratio|area|volume|perimeter|triangle|circle|radius|diameter|probability|mean|median|mode|matrix|vector|trigonometry|sine|cosine|tangent|logarithm|square root|prime|lcm|gcd|pythagoras|newton|velocity|acceleration|momentum|force|ohms?|voltage|current|resistance|stoichiometry|molarity|math|maths|step by step)\b|கணக்கு|சமன்பாடு|தீர்க்க|கூட்டு|கழி|பெருக்கு|வகு|சதவீதம்|பரப்பளவு|சுற்றளவு|படிப்படியாக)/i;
  return mathPattern.test(text);
}

function isQuickCasualRequest(text: string): boolean {
  const t = text.trim().toLowerCase();
  if (t.length > 48) return false;
  return /^(hi|hello|hey|ok|okay|thanks|thank you|good\s+(morning|afternoon|evening|night)|who are you|what is your name|what's your name|how are you|bye|goodbye|வணக்கம்|ஹலோ|நன்றி|உன் பெயர் என்ன)[.!?,\s]*$/i.test(
    t
  );
}

// Small bounded in-memory TTS cache so greetings and replayed phrases return in <5ms
const TTS_CACHE_MAX = 24;
const TTS_CACHE_TTL_MS = 10 * 60 * 1000;
const ttsCache = new Map<string, { audioBase64: string; mimeType: string; language: "en-US" | "ta-IN"; ts: number }>();

function getCachedTts(key: string) {
  const hit = ttsCache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.ts > TTS_CACHE_TTL_MS) {
    ttsCache.delete(key);
    return null;
  }
  // Refresh LRU order
  ttsCache.delete(key);
  ttsCache.set(key, hit);
  return hit;
}

function setCachedTts(key: string, value: { audioBase64: string; mimeType: string; language: "en-US" | "ta-IN" }) {
  if (ttsCache.size >= TTS_CACHE_MAX) {
    const oldestKey = ttsCache.keys().next().value;
    if (oldestKey) ttsCache.delete(oldestKey);
  }
  ttsCache.set(key, { ...value, ts: Date.now() });
}

function sanitizeHistory(history: unknown): Array<{ role: "user" | "assistant"; text: string }> {
  if (!Array.isArray(history)) return [];
  const cleaned: Array<{ role: "user" | "assistant"; text: string }> = [];
  for (const item of history.slice(-10)) {
    if (
      item &&
      typeof item === "object" &&
      ("role" in item) &&
      ("text" in item) &&
      (item.role === "user" || item.role === "assistant") &&
      typeof item.text === "string"
    ) {
      cleaned.push({ role: item.role, text: item.text.slice(0, 2000) });
    }
  }
  return cleaned;
}

const app = express();
app.disable("x-powered-by");

// Health check
app.get("/api/health", (_req, res) => {
  res.json({ ok: true, hasApiKey: Boolean(process.env.GEMINI_API_KEY) });
});

// Conversational AI chat & personal command classification
app.post("/api/chat", express.json({ limit: "1mb" }), async (req, res) => {
  try {
    const { message, language, history, verified, ownerName, vaultSummary } = req.body ?? {};
    if (typeof message !== "string" || !message.trim()) {
      res.status(400).json({ error: "Message text is required." });
      return;
    }
    const cleanMessage = message.trim().slice(0, 3000);
    const langPref = typeof language === "string" ? language : "auto";
    const isVerified = Boolean(verified);
    const safeOwner =
      typeof ownerName === "string" && ownerName.trim() ? ownerName.trim().slice(0, 60) : "Harish";
    const safeHistory = sanitizeHistory(history);

    // Only pass personal vault context to the model when the client explicitly verified the speaker.
    const safeVaultContext =
      isVerified && typeof vaultSummary === "string" && vaultSummary.trim()
        ? vaultSummary.trim().slice(0, 3500)
        : "LOCKED — no personal notes, reminders, or goals are available in this session.";

    const historyLines = safeHistory
      .map((m) => `${m.role === "user" ? "User" : "JARVIS"}: ${m.text}`)
      .join("\n");

    const asksForTamil = /\bin\s+tamil\b|தமிழில்|தமிழ்ல|tamil\s+explanation|explain\s+.*tamil/i.test(cleanMessage);
    const replyLang = asksForTamil ? "ta-IN" : detectLanguageHint(cleanMessage, langPref);
    const needsDeepReasoning = isMathOrStemRequest(cleanMessage);
    const thinkingLevel = needsDeepReasoning
      ? "medium"
      : isQuickCasualRequest(cleanMessage)
        ? "minimal"
        : "low";

    const systemInstruction = [
      `You are JARVIS, a calm, articulate, bilingual (English and Tamil) personal voice assistant and study partner for ${safeOwner}.`,
      `Language rule: If the user speaks Tamil, writes Tamil script, OR asks for an answer "in Tamil" / "தமிழில்", respond completely in clear, natural Tamil (you may include key scientific or mathematical terms in parentheses only when helpful). Otherwise respond in crisp, natural English.`,
      `Maths accuracy rule: Whenever the user asks a Maths or numerical Science problem, carefully verify every calculation step by step before answering. Present clear numbered steps on separate lines (Step 1: ..., Step 2: ..., Final Answer: ...). Never skip algebraic steps or give a wrong final number.`,
      `General / English / Science rule: Give accurate, helpful, easy-to-understand answers. For casual questions, keep replies concise and natural (2 to 5 clear sentences). For Maths, Science, or English grammar questions that need structure, include the full clear explanation.`,
      `Never repeat greetings like "Hi ${safeOwner}" on every turn—only greet if the user greets you.`,
      `If the user asks "What is your name?" or who you are, clearly state that you are JARVIS, ${safeOwner}'s personal voice assistant.`,
      `Avoid raw markdown symbols like **, ##, or backticks so text-to-speech reads cleanly.`,
      `Security rule: Speaker verification status is currently ${isVerified ? "VERIFIED OWNER (" + safeOwner + ")" : "UNVERIFIED / LOCKED"}.`,
      `Personal vault context (private notes, reminders, study goals): ${safeVaultContext}`,
      `If the user requests personal/private information (their notes, reminders, tasks, schedule, passwords, vault items, or deleting/changing voice profile) AND status is UNVERIFIED / LOCKED, NEVER fabricate or reveal private data. Instead politely explain that voice verification is required or they can unlock with their PIN.`,
      `Return valid JSON matching the schema with:`,
      `- reply: your complete, non-empty answer to display on screen (use clear numbered lines for Maths step-by-step solutions).`,
      `- spokenText: a smooth, natural version of the answer phrased for reading aloud cleanly (spell out math expressions naturally like "2x plus 5 equals 17", keep it accurate and concise without skipping the final answer).`,
      `- speechLang: "ta-IN" if reply is primarily Tamil, otherwise "en-US".`,
      `- isPersonalAction: true if the user asked to read/add/delete private notes, reminders, personal study goals, or manage voice security/PIN.`,
      `- vaultAction: optional structured action when verified (type: "none" | "add_note" | "add_reminder" | "add_goal" | "list_vault" | "lock_session" | "open_study" | "open_enrollment"). Include "content" for add_* actions, and optional "due" text for reminders.`,
      `- followUpStudyTopic: optional short topic string if the user explicitly wants to study/flashcard/quiz a topic in the Study tab.`,
    ].join("\n");

    const userPrompt = [
      historyLines ? `Recent conversation:\n${historyLines}\n` : "",
      `Language preference: ${langPref} (default reply language: ${replyLang})`,
      `Current request: ${cleanMessage}`,
    ]
      .filter(Boolean)
      .join("\n");

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: systemInstruction,
      input: userPrompt,
      store: false,
      generation_config: { thinking_level: thinkingLevel },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: {
          type: "object",
          properties: {
            reply: { type: "string" },
            spokenText: { type: "string" },
            speechLang: { type: "string", enum: ["en-US", "ta-IN"] },
            isPersonalAction: { type: "boolean" },
            vaultAction: {
              type: "object",
              properties: {
                type: {
                  type: "string",
                  enum: [
                    "none",
                    "add_note",
                    "add_reminder",
                    "add_goal",
                    "list_vault",
                    "lock_session",
                    "open_study",
                    "open_enrollment",
                  ],
                },
                content: { type: "string" },
                due: { type: "string" },
              },
              required: ["type"],
            },
            followUpStudyTopic: { type: "string" },
          },
          required: ["reply", "speechLang", "isPersonalAction"],
        },
      },
    });

    const parsed = safeJsonParse<{
      reply: string;
      spokenText?: string;
      speechLang: "en-US" | "ta-IN";
      isPersonalAction: boolean;
      vaultAction?: { type: string; content?: string; due?: string };
      followUpStudyTopic?: string;
    }>(interaction.output_text, {
      reply: "",
      speechLang: replyLang,
      isPersonalAction: false,
      vaultAction: { type: "none" },
    });

    if (!parsed.reply || !parsed.reply.trim()) {
      const rawFallback = (interaction.output_text || "").trim();
      if (!rawFallback) {
        res.status(502).json({ error: "Gemini returned an empty response. Please try asking again." });
        return;
      }
      parsed.reply = rawFallback;
    }

    parsed.reply = parsed.reply.trim();
    parsed.spokenText = typeof parsed.spokenText === "string" && parsed.spokenText.trim()
      ? parsed.spokenText.trim()
      : parsed.reply;
    parsed.speechLang = /[\u0B80-\u0BFF]/.test(parsed.reply) ? "ta-IN" : "en-US";

    // Enforce server-side safeguard: never return data-mutating vault actions when unverified.
    if (!isVerified && parsed.vaultAction && ["add_note", "add_reminder", "add_goal", "list_vault"].includes(parsed.vaultAction.type)) {
      parsed.vaultAction = { type: "none" };
      parsed.isPersonalAction = true;
    }

    res.json(parsed);
  } catch (err) {
    const { status, message } = normalizeError(err);
    res.status(status).json({ error: message });
  }
});

// Study Assistant: explanations, flashcards, quizzes in English or Tamil
app.post("/api/study", express.json({ limit: "1mb" }), async (req, res) => {
  try {
    const { topic, mode, language, detailLevel } = req.body ?? {};
    if (typeof topic !== "string" || !topic.trim()) {
      res.status(400).json({ error: "Please enter a study topic or question." });
      return;
    }
    const cleanTopic = topic.trim().slice(0, 1200);
    const cleanMode = ["explain", "flashcards", "quiz", "summary"].includes(mode) ? mode : "explain";
    const langHint = language === "ta-IN" ? "Tamil (clear educational Tamil with key English technical terms in parentheses when helpful)" : "English";
    const level = ["beginner", "intermediate", "advanced"].includes(detailLevel) ? detailLevel : "intermediate";

    const schemaByMode =
      cleanMode === "flashcards"
        ? {
            type: "object",
            properties: {
              title: { type: "string" },
              spokenIntro: { type: "string" },
              flashcards: {
                type: "array",
                items: {
                  type: "object",
                  properties: {
                    question: { type: "string" },
                    answer: { type: "string" },
                    hint: { type: "string" },
                  },
                  required: ["question", "answer"],
                },
              },
            },
            required: ["title", "spokenIntro", "flashcards"],
          }
        : cleanMode === "quiz"
          ? {
              type: "object",
              properties: {
                title: { type: "string" },
                spokenIntro: { type: "string" },
                quiz: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      question: { type: "string" },
                      options: { type: "array", items: { type: "string" } },
                      correctIndex: { type: "integer" },
                      explanation: { type: "string" },
                    },
                    required: ["question", "options", "correctIndex", "explanation"],
                  },
                },
              },
              required: ["title", "spokenIntro", "quiz"],
            }
          : {
              type: "object",
              properties: {
                title: { type: "string" },
                spokenIntro: { type: "string" },
                explanation: { type: "string" },
                keyPoints: { type: "array", items: { type: "string" } },
                example: { type: "string" },
              },
              required: ["title", "spokenIntro", "explanation", "keyPoints"],
            };

    const instruction = [
      `You are JARVIS Study Assistant helping a student learn Maths, Science, English, and general subjects accurately at the ${level} level.`,
      `Write all content in ${langHint}.`,
      `Mode: ${cleanMode}.`,
      `Maths accuracy rule: If the topic is Maths or contains equations/numerical problems, verify all arithmetic carefully and write clear, numbered step-by-step worked solutions showing every intermediate step and the final verified answer.`,
      cleanMode === "flashcards" ? "Create 5 crisp, memorable study flashcards with clear questions, accurate answers, and a short optional hint." : "",
      cleanMode === "quiz" ? "Create 4 multiple-choice questions with exactly 4 options each, accurate 0-based correctIndex, and a concise explanation." : "",
      cleanMode === "summary" ? "Provide a tight, high-retention summary paragraph and 5 core takeaways." : "",
      cleanMode === "explain" ? "Provide a clear, intuitive explanation (with step-by-step worked derivation for Maths), 4-5 key points, and one relatable real-world analogy or worked example." : "",
      `Include a short 1-2 sentence spokenIntro suitable for reading aloud naturally via text-to-speech (avoid markdown symbols).`,
    ]
      .filter(Boolean)
      .join("\n");

    const interaction = await ai.interactions.create({
      model: "gemini-helium",
      system_instruction: instruction,
      input: `Topic: ${cleanTopic}`,
      store: false,
      generation_config: { thinking_level: "medium" },
      response_format: {
        type: "text",
        mime_type: "application/json",
        schema: schemaByMode,
      },
    });

    const data = safeJsonParse<Record<string, unknown>>(interaction.output_text, {
      title: cleanTopic,
      spokenIntro: interaction.output_text?.slice(0, 220) || "Here is your study material.",
      explanation: interaction.output_text || "",
      keyPoints: [],
    });

    res.json({
      mode: cleanMode,
      speechLang: language === "ta-IN" ? "ta-IN" : "en-US",
      ...data,
    });
  } catch (err) {
    const { status, message } = normalizeError(err);
    res.status(status).json({ error: message });
  }
});

// Natural spoken audio using Gemini 3.8 Flash Lite TTS (returns WAV base64)
app.post("/api/tts", express.json({ limit: "256kb" }), async (req, res) => {
  try {
    const { text, language } = req.body ?? {};
    if (typeof text !== "string" || !text.trim()) {
      res.status(400).json({ error: "Text is required for speech synthesis." });
      return;
    }
    const cleanText = text
      .replace(/```[\s\S]*?```/g, " Code block omitted. ")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*#_`~>]+/g, " ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 1400);

    const speechLang = detectLanguageHint(cleanText, typeof language === "string" ? language : "auto");
    const cacheKey = `${speechLang}::${cleanText}`;
    const cached = getCachedTts(cacheKey);
    if (cached) {
      res.setHeader("X-TTS-Cache", "HIT");
      res.json({
        audioBase64: cached.audioBase64,
        mimeType: cached.mimeType,
        language: cached.language,
      });
      return;
    }

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.8-flash-lite-tts",
      input: [
        {
          type: "text",
          text: cleanText,
          annotations: [
            {
              type: "speech_metadata",
              style:
                speechLang === "ta-IN"
                  ? "Natural, warm, clear, calm male Tamil personal assistant voice"
                  : "Natural, crisp, clear, calm male British-style intelligent assistant voice",
            },
          ],
        },
      ],
      response_format: { type: "audio" },
      generation_config: {
        speech_config: [
          {
            language: speechLang,
            voice: "Charon",
          },
        ],
      },
      store: false,
    });

    const audio = interaction.output_audio;
    if (!audio?.data) {
      res.status(502).json({ error: "TTS service returned no audio data." });
      return;
    }

    const payload = {
      audioBase64: audio.data,
      mimeType: audio.mime_type || "audio/wav",
      language: speechLang,
    };
    setCachedTts(cacheKey, payload);
    res.setHeader("X-TTS-Cache", "MISS");
    res.json(payload);
  } catch (err) {
    const { status, message } = normalizeError(err);
    res.status(status).json({ error: message });
  }
});

// Fallback server-side audio transcription using Gemini 3.5 Transcribe
app.post("/api/transcribe", express.json({ limit: "8mb" }), async (req, res) => {
  try {
    const { audioBase64, mimeType, language } = req.body ?? {};
    if (typeof audioBase64 !== "string" || !audioBase64.trim()) {
      res.status(400).json({ error: "Audio payload is required." });
      return;
    }
    const baseMime = typeof mimeType === "string" ? mimeType.split(";")[0].trim().toLowerCase() : "audio/webm";
    if (!ALLOWED_AUDIO_MIMES.has(baseMime)) {
      res.status(400).json({ error: "Unsupported audio format." });
      return;
    }
    if (audioBase64.length > 7_500_000) {
      res.status(413).json({ error: "Audio clip is too large. Keep clips under 25 seconds." });
      return;
    }

    const langPrompt =
      language === "ta-IN"
        ? "Transcribe the spoken Tamil (and any English words) accurately. Output only the spoken transcript."
        : language === "en-IN" || language === "en-US"
          ? "Transcribe the spoken English accurately. Output only the spoken transcript."
          : "Transcribe the spoken audio accurately in its original language (English or Tamil). Output only the spoken transcript.";

    const interaction = await audioAi.interactions.create({
      model: "gemini-3.5-transcribe",
      input: [
        {
          type: "audio",
          data: audioBase64,
          mime_type: baseMime,
        },
        {
          type: "text",
          text: langPrompt,
        },
      ],
      store: false,
    });

    const transcript = (interaction.output_text || "").trim();
    res.json({
      transcript,
      detectedLang: /[\u0B80-\u0BFF]/.test(transcript) ? "ta-IN" : "en-US",
    });
  } catch (err) {
    const { status, message } = normalizeError(err);
    res.status(status).json({ error: message });
  }
});

async function startServer() {
  if (!isProduction) {
    const { createServer } = await import("vite");
    const vite = await createServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, "dist");
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get("*", (_req, res) => {
        res.sendFile(path.join(distDir, "index.html"));
      });
    }
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`JARVIS server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
