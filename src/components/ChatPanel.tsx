import { useEffect, useRef, useState } from "react";
import { Send, Trash2, Volume2 } from "lucide-react";
import type { ChatMessage, LanguageMode } from "../types";

interface ChatPanelProps {
  messages: ChatMessage[];
  busy: boolean;
  language: LanguageMode;
  onSend: (text: string) => Promise<void>;
  onSpeak: (text: string, lang?: "en-US" | "ta-IN") => void;
  onClear: () => void;
}

const SUGGESTIONS_EN = [
  "Explain quantum tunneling simply",
  "Show my reminders",
  "Help me plan a 1-hour physics study block",
];

const SUGGESTIONS_TA = [
  "ஒளிச்சேர்க்கை பற்றி எளிமையாக விளக்கு",
  "என் குறிப்புகளைக் காட்டு",
  "நியூட்டனின் மூன்றாம் விதியை உதாரணத்துடன் கூறு",
];

export function ChatPanel({
  messages,
  busy,
  language,
  onSend,
  onSpeak,
  onClear,
}: ChatPanelProps) {
  const [input, setInput] = useState("");
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, busy]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    const text = input.trim();
    setInput("");
    await onSend(text);
  };

  const suggestions = language === "ta-IN" ? SUGGESTIONS_TA : SUGGESTIONS_EN;

  return (
    <section className="flex flex-col h-[500px] lg:h-[560px] rounded-xl bg-[#070d16] border border-sky-500/15 overflow-hidden">
      <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-800/80">
        <div>
          <h2 className="font-display text-sm font-semibold tracking-wide text-slate-100">
            Assistant Conversation
          </h2>
          <p className="text-xs text-slate-500">
            Public AI Q&amp;A works anytime · Personal commands require voice or PIN verification
          </p>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs text-slate-400 hover:text-rose-300 hover:bg-rose-500/10 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Clear
          </button>
        )}
      </div>

      {/* Message stream */}
      <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center px-4">
            <p className="text-sm text-slate-300 max-w-sm leading-relaxed">
              Say <span className="text-sky-300 font-medium">"Hey JARVIS"</span> hands-free, tap the
              glowing orb, or type a message in English or தமிழ்.
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2 max-w-md">
              {suggestions.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  onClick={() => void onSend(prompt)}
                  className="px-3 py-1.5 rounded-lg bg-[#0b1422] border border-slate-800 text-xs text-slate-300 hover:border-sky-500/40 hover:text-sky-200 transition-colors cursor-pointer"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => {
            const isUser = msg.role === "user";
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isUser ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-xl px-4 py-3 text-sm leading-relaxed break-words ${
                    isUser
                      ? "bg-sky-500/15 border border-sky-400/30 text-slate-100"
                      : "bg-[#0b1422] border border-slate-800/90 text-slate-200"
                  }`}
                >
                  <p className="whitespace-pre-wrap">{msg.text}</p>
                </div>

                <div className="mt-1.5 px-1 flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-500">
                  <span>{isUser ? "You" : "JARVIS"}</span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {new Date(msg.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                  {msg.language && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{msg.language === "ta-IN" ? "தமிழ்" : "EN"}</span>
                    </>
                  )}
                  {msg.verification && msg.verification.status !== "public" && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span
                        className={
                          msg.verification.status === "verified" || msg.verification.status === "pin"
                            ? "text-sky-400"
                            : "text-rose-400"
                        }
                      >
                        {msg.verification.status === "verified"
                          ? `Verified${typeof msg.verification.score === "number" ? ` ${Math.round(msg.verification.score * 100)}%` : ""}`
                          : msg.verification.status === "pin"
                            ? "PIN Verified"
                            : msg.verification.status === "unavailable"
                              ? "Verify Unavailable"
                              : "Blocked · Unverified"}
                      </span>
                    </>
                  )}
                  {!isUser && (
                    <button
                      type="button"
                      onClick={() => onSpeak(msg.text, msg.language)}
                      aria-label="Replay spoken reply"
                      className="inline-flex items-center gap-1 ml-1 text-sky-400/90 hover:text-sky-300 transition-colors cursor-pointer"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                      <span>Replay</span>
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}

        {busy && (
          <div className="flex items-start">
            <div className="px-4 py-3 rounded-xl bg-[#0b1422] border border-slate-800 text-xs font-mono text-sky-300">
              Thinking...
            </div>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="flex items-center gap-2.5 p-3.5 border-t border-slate-800/80 bg-[#050a12]"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={
            language === "ta-IN"
              ? "தமிழில் அல்லது ஆங்கிலத்தில் கேளுங்கள்..."
              : "Ask JARVIS anything in English or தமிழ்..."
          }
          className="flex-1 min-w-0 px-3.5 py-2.5 rounded-lg bg-[#0b1422] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          aria-label="Send message"
          className="inline-flex items-center justify-center gap-1.5 py-2.5 px-4 rounded-lg bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" />
          <span className="hidden sm:inline">Send</span>
        </button>
      </form>
    </section>
  );
}
