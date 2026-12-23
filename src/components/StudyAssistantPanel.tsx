import { useEffect, useState } from "react";
import { BookOpen, CheckCircle2, Layers, ListChecks, Loader2, RotateCw, Volume2, XCircle } from "lucide-react";
import type { LanguageMode, StudyResult } from "../types";

interface StudyAssistantPanelProps {
  language: LanguageMode;
  initialTopic?: string;
  onSpeak: (text: string, lang?: "en-US" | "ta-IN") => void;
}

type StudyMode = "explain" | "summary" | "flashcards" | "quiz";

export function StudyAssistantPanel({
  language,
  initialTopic,
  onSpeak,
}: StudyAssistantPanelProps) {
  const [topic, setTopic] = useState(initialTopic || "");
  const [mode, setMode] = useState<StudyMode>("explain");
  const [studyLang, setStudyLang] = useState<"en-US" | "ta-IN">(
    language === "ta-IN" ? "ta-IN" : "en-US"
  );
  const [level, setLevel] = useState<"beginner" | "intermediate" | "advanced">("intermediate");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<StudyResult | null>(null);
  const [flipped, setFlipped] = useState<Record<number, boolean>>({});
  const [answers, setAnswers] = useState<Record<number, number>>({});

  useEffect(() => {
    if (initialTopic) setTopic(initialTopic);
  }, [initialTopic]);

  const handleGenerate = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!topic.trim() || loading) return;

    setLoading(true);
    setError("");
    setFlipped({});
    setAnswers({});
    try {
      const res = await fetch("/api/study", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topic: topic.trim(),
          mode,
          language: studyLang,
          detailLevel: level,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Could not generate study material.");
      }
      setResult(data as StudyResult);
      if (data.spokenIntro) {
        onSpeak(data.spokenIntro, data.speechLang || studyLang);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Study request failed.");
    } finally {
      setLoading(false);
    }
  };

  const quizScore = result?.quiz
    ? result.quiz.reduce((acc, q, idx) => acc + (answers[idx] === q.correctIndex ? 1 : 0), 0)
    : 0;
  const quizAnswered = Object.keys(answers).length;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800/80 pb-4">
        <h2 className="font-display text-2xl font-semibold text-slate-100">Study Assistant</h2>
        <p className="mt-1 text-sm text-slate-400">
          Generate clear explanations, flashcards, summaries, and quizzes in English or தமிழ் with spoken narration.
        </p>
      </div>

      {/* Prompt & Controls */}
      <form
        onSubmit={(e) => void handleGenerate(e)}
        className="rounded-xl bg-[#070d16] border border-sky-500/15 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#040810] border border-slate-800">
            {(
              [
                { id: "explain", label: "Explain", icon: BookOpen },
                { id: "summary", label: "Summary", icon: ListChecks },
                { id: "flashcards", label: "Flashcards", icon: Layers },
                { id: "quiz", label: "Quiz", icon: CheckCircle2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setMode(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  mode === id
                    ? "bg-sky-500/20 text-sky-200"
                    : "text-slate-400 hover:text-slate-200"
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Study language"
              value={studyLang}
              onChange={(e) => setStudyLang(e.target.value as "en-US" | "ta-IN")}
              className="px-3 py-1.5 rounded-lg bg-[#040810] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="en-US">English</option>
              <option value="ta-IN">தமிழ் (Tamil)</option>
            </select>
            <select
              aria-label="Difficulty level"
              value={level}
              onChange={(e) => setLevel(e.target.value as "beginner" | "intermediate" | "advanced")}
              className="px-3 py-1.5 rounded-lg bg-[#040810] border border-slate-800 text-xs text-slate-200 focus:outline-none focus:border-sky-400"
            >
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={topic}
            onChange={(e) => setTopic(e.target.value)}
            placeholder={
              studyLang === "ta-IN"
                ? "உதாரணம்: ஒளிச்சேர்க்கை, மின்னோட்டம், திருக்குறள்..."
                : "Enter a topic (e.g., Newton's Laws, Neural Networks, Organic Chemistry)..."
            }
            className="flex-1 px-4 py-2.5 rounded-lg bg-[#040810] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          <button
            type="submit"
            disabled={loading || !topic.trim()}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {loading && <Loader2 className="w-4 h-4 animate-spin" />}
            {loading ? "Generating..." : "Generate"}
          </button>
        </div>

        {error && (
          <p role="alert" className="text-xs text-rose-400">
            {error}
          </p>
        )}
      </form>

      {/* Output area */}
      {!result && !loading && (
        <div className="py-10 text-center border-t border-slate-800/60">
          <p className="text-sm text-slate-400">
            Pick a mode above and enter any subject. JARVIS will prepare the lesson and read a quick introduction aloud.
          </p>
          <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
            {(studyLang === "ta-IN"
              ? ["இருபடிச் சமன்பாடு (Maths)", "நியூட்டன் விதிகள் (Science)", "English Grammar Tenses", "ஒளிச்சேர்க்கை"]
              : ["Linear Equations: 2x + 5 = 17", "Newton's Laws of Motion", "English Tenses & Grammar", "Photosynthesis"]
            ).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setTopic(preset)}
                className="px-3 py-1.5 rounded-md bg-[#0b1422] border border-slate-800 text-xs text-slate-300 hover:border-sky-500/40 hover:text-sky-200 transition-colors cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {result && (
        <div className="rounded-xl bg-[#070d16] border border-sky-500/15 p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-800/70 pb-4">
            <div>
              <p className="text-xs font-mono text-sky-400 capitalize">{result.mode}</p>
              <h3 className="mt-1 font-display text-xl font-semibold text-slate-100">
                {result.title}
              </h3>
            </div>
            <button
              type="button"
              onClick={() => {
                const spoken =
                  result.explanation ||
                  `${result.title}. ${result.spokenIntro || ""}`;
                onSpeak(spoken.slice(0, 1100), result.speechLang);
              }}
              className="inline-flex items-center gap-2 py-2 px-4 rounded-lg bg-[#0b1422] border border-sky-500/30 text-xs font-medium text-sky-200 hover:bg-sky-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Volume2 className="w-3.5 h-3.5" />
              Read Aloud
            </button>
          </div>

          {(result.mode === "explain" || result.mode === "summary") && (
            <div className="space-y-5">
              {result.explanation && (
                <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-wrap max-w-3xl">
                  {result.explanation}
                </p>
              )}
              {result.keyPoints && result.keyPoints.length > 0 && (
                <div>
                  <h4 className="font-display text-sm font-semibold text-sky-300 mb-2.5">
                    Key Takeaways
                  </h4>
                  <ul className="space-y-2">
                    {result.keyPoints.map((pt, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-sm text-slate-300 leading-relaxed">
                        <span className="font-mono text-xs text-sky-400 mt-0.5">
                          0{idx + 1}
                        </span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {result.example && (
                <div className="p-4 rounded-lg bg-[#040810] border border-slate-800/90">
                  <p className="text-xs font-mono text-slate-400 mb-1">Example &amp; Analogy</p>
                  <p className="text-sm text-slate-200 leading-relaxed">{result.example}</p>
                </div>
              )}
            </div>
          )}

          {result.mode === "flashcards" && result.flashcards && (
            <div className="grid sm:grid-cols-2 gap-4">
              {result.flashcards.map((card, idx) => {
                const isFlipped = Boolean(flipped[idx]);
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => setFlipped((prev) => ({ ...prev, [idx]: !prev[idx] }))}
                    className={`text-left min-h-[150px] rounded-xl p-5 border transition-colors cursor-pointer flex flex-col justify-between ${
                      isFlipped
                        ? "bg-sky-500/10 border-sky-400/40"
                        : "bg-[#040810] border-slate-800 hover:border-sky-500/35"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs font-mono text-slate-500 mb-2">
                        <span>
                          Card {idx + 1} · {isFlipped ? "Answer" : "Question"}
                        </span>
                        <RotateCw className="w-3.5 h-3.5 text-sky-400" />
                      </div>
                      <p className="text-sm text-slate-100 leading-relaxed">
                        {isFlipped ? card.answer : card.question}
                      </p>
                    </div>
                    {!isFlipped && card.hint && (
                      <p className="mt-3 text-xs text-slate-500">Hint: {card.hint}</p>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {result.mode === "quiz" && result.quiz && (
            <div className="space-y-6">
              {quizAnswered === result.quiz.length && (
                <div className="p-4 rounded-lg bg-sky-500/10 border border-sky-400/30 flex items-center justify-between">
                  <span className="text-sm font-medium text-sky-100">
                    Quiz Complete · Score: <span className="font-mono">{quizScore}/{result.quiz.length}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setAnswers({})}
                    className="text-xs font-medium text-sky-300 hover:underline cursor-pointer"
                  >
                    Retry Quiz
                  </button>
                </div>
              )}

              {result.quiz.map((q, qIdx) => {
                const selected = answers[qIdx];
                const isAnswered = selected !== undefined;
                return (
                  <div key={qIdx} className="space-y-3 border-b border-slate-800/60 pb-5 last:border-b-0">
                    <p className="text-sm font-medium text-slate-100 leading-relaxed">
                      <span className="font-mono text-sky-400 mr-2">Q{qIdx + 1}.</span>
                      {q.question}
                    </p>
                    <div className="grid sm:grid-cols-2 gap-2.5">
                      {q.options.map((opt, optIdx) => {
                        const isPicked = selected === optIdx;
                        const isRight = q.correctIndex === optIdx;
                        let style =
                          "bg-[#040810] border-slate-800 text-slate-300 hover:border-sky-500/40";
                        if (isAnswered) {
                          if (isRight) {
                            style = "bg-emerald-500/15 border-emerald-400/50 text-emerald-200";
                          } else if (isPicked && !isRight) {
                            style = "bg-rose-500/15 border-rose-400/50 text-rose-200";
                          } else {
                            style = "bg-[#040810] border-slate-800/60 text-slate-500";
                          }
                        }
                        return (
                          <button
                            key={optIdx}
                            type="button"
                            disabled={isAnswered}
                            onClick={() => setAnswers((prev) => ({ ...prev, [qIdx]: optIdx }))}
                            className={`text-left px-3.5 py-2.5 rounded-lg border text-sm transition-colors flex items-center justify-between gap-2 cursor-pointer disabled:cursor-default ${style}`}
                          >
                            <span>{opt}</span>
                            {isAnswered && isRight && <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-400" />}
                            {isAnswered && isPicked && !isRight && <XCircle className="w-4 h-4 shrink-0 text-rose-400" />}
                          </button>
                        );
                      })}
                    </div>
                    {isAnswered && (
                      <p className="text-xs text-slate-400 leading-relaxed">
                        {q.explanation}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
