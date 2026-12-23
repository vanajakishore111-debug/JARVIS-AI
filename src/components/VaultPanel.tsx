import { useState } from "react";
import { Check, KeyRound, Lock, Mic, Plus, Trash2 } from "lucide-react";
import type { VaultCategory, VaultItem } from "../types";

interface VaultPanelProps {
  isUnlocked: boolean;
  items: VaultItem[];
  hasEnrolledVoice: boolean;
  onAddItem: (category: VaultCategory, content: string, due?: string) => Promise<void>;
  onToggleGoal: (id: string) => Promise<void>;
  onDeleteItem: (id: string) => Promise<void>;
  onRequestPinUnlock: () => void;
  onRequestVoiceVerify: () => void;
  onLockNow: () => void;
}

const CATEGORIES: Array<{ id: VaultCategory; label: string }> = [
  { id: "note", label: "Notes" },
  { id: "reminder", label: "Reminders" },
  { id: "goal", label: "Study Goals" },
];

export function VaultPanel({
  isUnlocked,
  items,
  hasEnrolledVoice,
  onAddItem,
  onToggleGoal,
  onDeleteItem,
  onRequestPinUnlock,
  onRequestVoiceVerify,
  onLockNow,
}: VaultPanelProps) {
  const [filter, setFilter] = useState<VaultCategory | "all">("all");
  const [category, setCategory] = useState<VaultCategory>("note");
  const [content, setContent] = useState("");
  const [due, setDue] = useState("");
  const [saving, setSaving] = useState(false);

  if (!isUnlocked) {
    return (
      <div className="max-w-xl mx-auto py-16 px-6 text-center">
        <div className="w-16 h-16 mx-auto rounded-full bg-rose-500/10 border border-rose-500/30 flex items-center justify-center">
          <Lock className="w-7 h-7 text-rose-400" />
        </div>
        <h2 className="mt-5 font-display text-2xl font-semibold text-slate-100">
          Personal Vault Locked
        </h2>
        <p className="mt-2 text-sm text-slate-400 leading-relaxed">
          Private notes, reminders, and study goals are encrypted on this device and hidden while the
          speaker is unverified. Verify your voice or enter your PIN to access them.
        </p>

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          {hasEnrolledVoice && (
            <button
              type="button"
              onClick={onRequestVoiceVerify}
              className="inline-flex items-center gap-2 py-2.5 px-5 rounded-lg bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Mic className="w-4 h-4" />
              Verify with &quot;Hey JARVIS&quot;
            </button>
          )}
          <button
            type="button"
            onClick={onRequestPinUnlock}
            className="inline-flex items-center gap-2 py-2.5 px-5 rounded-lg bg-[#0b1422] border border-sky-500/30 text-sky-200 text-sm font-medium hover:border-sky-400/60 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <KeyRound className="w-4 h-4" />
            Unlock with PIN
          </button>
        </div>
      </div>
    );
  }

  const filtered = filter === "all" ? items : items.filter((item) => item.category === filter);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!content.trim() || saving) return;
    setSaving(true);
    try {
      await onAddItem(category, content.trim(), due.trim() || undefined);
      setContent("");
      setDue("");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800/80 pb-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-slate-100">Personal Vault</h2>
          <p className="mt-1 text-sm text-slate-400">
            Encrypted on this device · Accessible only when your voice or PIN is verified
          </p>
        </div>
        <button
          type="button"
          onClick={onLockNow}
          className="inline-flex items-center gap-2 py-2 px-4 rounded-lg bg-[#0b1422] border border-slate-700 text-xs font-medium text-slate-200 hover:border-rose-500/50 hover:text-rose-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Lock className="w-3.5 h-3.5" />
          Lock Vault
        </button>
      </div>

      {/* Add private item form */}
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="rounded-xl bg-[#070d16] border border-sky-500/15 p-5 space-y-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setCategory(c.id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                category === c.id
                  ? "bg-sky-500/20 text-sky-200 border border-sky-400/40"
                  : "bg-[#0b1422] text-slate-400 border border-slate-800 hover:text-slate-200"
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col sm:flex-row gap-3">
          <input
            type="text"
            value={content}
            onChange={(e) => setContent(e.target.value)}
            placeholder={
              category === "note"
                ? "Write a private note..."
                : category === "reminder"
                  ? "Add a reminder (English or தமிழ்)..."
                  : "Add a personal study goal..."
            }
            className="flex-1 px-4 py-2.5 rounded-lg bg-[#040810] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
          />
          {category === "reminder" && (
            <input
              type="text"
              value={due}
              onChange={(e) => setDue(e.target.value)}
              placeholder="When? (e.g. 6 PM)"
              className="sm:w-44 px-4 py-2.5 rounded-lg bg-[#040810] border border-slate-800 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-sky-400"
            />
          )}
          <button
            type="submit"
            disabled={saving || !content.trim()}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-lg bg-sky-500 text-slate-950 text-sm font-semibold hover:bg-sky-400 disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Save
          </button>
        </div>
      </form>

      {/* Filter tabs */}
      <div className="flex items-center gap-1 p-1 bg-[#070d16] border border-slate-800/80 rounded-lg w-fit">
        {(["all", "note", "reminder", "goal"] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setFilter(tab)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              filter === tab
                ? "bg-sky-500/20 text-sky-200"
                : "text-slate-400 hover:text-slate-200"
            }`}
          >
            {tab === "all" ? "All Items" : tab === "note" ? "Notes" : tab === "reminder" ? "Reminders" : "Goals"}
          </button>
        ))}
      </div>

      {/* Items list */}
      {filtered.length === 0 ? (
        <div className="py-12 text-center border-t border-slate-800/60">
          <p className="text-sm text-slate-400">
            No private items saved yet. Try saying "Hey JARVIS, add a reminder to study physics at 7 PM."
          </p>
        </div>
      ) : (
        <div className="divide-y divide-slate-800/70 border-t border-b border-slate-800/70">
          {filtered.map((item) => (
            <div key={item.id} className="py-4 flex items-start justify-between gap-4">
              <div className="flex items-start gap-3 min-w-0">
                {(item.category === "goal" || item.category === "reminder") && (
                  <button
                    type="button"
                    onClick={() => void onToggleGoal(item.id)}
                    aria-label={item.completed ? "Mark incomplete" : "Mark complete"}
                    className={`mt-0.5 w-5 h-5 rounded flex items-center justify-center border shrink-0 transition-colors cursor-pointer ${
                      item.completed
                        ? "bg-sky-500 border-sky-400 text-slate-950"
                        : "border-slate-600 hover:border-sky-400"
                    }`}
                  >
                    {item.completed && <Check className="w-3.5 h-3.5" />}
                  </button>
                )}
                <div className="min-w-0">
                  <p
                    className={`text-sm leading-relaxed break-words ${
                      item.completed ? "line-through text-slate-500" : "text-slate-100"
                    }`}
                  >
                    {item.content}
                  </p>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500 font-mono">
                    <span className="capitalize">{item.category}</span>
                    {item.due && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-sky-400/90">{item.due}</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span>
                      {new Date(item.createdAt).toLocaleDateString(undefined, {
                        month: "short",
                        day: "numeric",
                      })}
                    </span>
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void onDeleteItem(item.id)}
                aria-label="Delete item"
                className="p-2 rounded-md text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 transition-colors shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
