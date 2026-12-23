import { useEffect, useState } from "react";
import { Delete, KeyRound, Lock, ShieldCheck, X } from "lucide-react";
import { setOwnerPin, verifyOwnerPin } from "../lib/secureStore";

export type PinModalMode = "setup" | "unlock" | "confirm";

interface PinModalProps {
  open: boolean;
  mode: PinModalMode;
  reason?: string;
  onClose: () => void;
  onSuccess: () => void;
}

export function PinModal({ open, mode, reason, onClose, onSuccess }: PinModalProps) {
  const [pin, setPin] = useState("");
  const [firstPin, setFirstPin] = useState("");
  const [step, setStep] = useState<"enter" | "confirm">("enter");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open) {
      setPin("");
      setFirstPin("");
      setStep("enter");
      setError("");
      setBusy(false);
    }
  }, [open, mode]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      if (/^\d$/.test(e.key)) {
        setPin((prev) => (prev.length < 6 ? prev + e.key : prev));
        setError("");
      } else if (e.key === "Backspace") {
        setPin((prev) => prev.slice(0, -1));
        setError("");
      } else if (e.key === "Enter") {
        void handleSubmit();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  if (!open) return null;

  const title =
    mode === "setup"
      ? step === "enter"
        ? "Create Owner PIN"
        : "Confirm Owner PIN"
      : mode === "confirm"
        ? "Confirm Security PIN"
        : "Unlock with PIN";

  const subtitle =
    reason ||
    (mode === "setup"
      ? "Choose a 4 to 6 digit fallback PIN for private access and voice sample deletion."
      : "Enter your owner PIN to verify identity.");

  const handleDigit = (d: string) => {
    if (busy || pin.length >= 6) return;
    setPin((prev) => prev + d);
    setError("");
  };

  const handleSubmit = async () => {
    if (busy) return;
    if (pin.length < 4) {
      setError("Enter at least 4 digits.");
      return;
    }

    setBusy(true);
    setError("");
    try {
      if (mode === "setup") {
        if (step === "enter") {
          setFirstPin(pin);
          setPin("");
          setStep("confirm");
          setBusy(false);
          return;
        }
        if (pin !== firstPin) {
          setError("PINs do not match. Try again.");
          setPin("");
          setFirstPin("");
          setStep("enter");
          setBusy(false);
          return;
        }
        await setOwnerPin(pin);
        onSuccess();
        return;
      }

      const result = await verifyOwnerPin(pin);
      if (result.ok) {
        onSuccess();
      } else {
        setError(result.error || "Incorrect PIN.");
        setPin("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not process PIN.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="pin-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4"
    >
      <div className="w-full max-w-sm rounded-xl bg-[#070d16] border border-sky-500/25 p-6 shadow-2xl">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-2.5">
            {mode === "setup" ? (
              <KeyRound className="w-5 h-5 text-sky-400 shrink-0" />
            ) : mode === "confirm" ? (
              <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
            ) : (
              <Lock className="w-5 h-5 text-sky-400 shrink-0" />
            )}
            <h2 id="pin-modal-title" className="font-display text-lg font-semibold text-slate-100">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close PIN dialog"
            className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="mt-2 text-sm text-slate-400 leading-relaxed">{subtitle}</p>

        {/* PIN mask dots */}
        <div className="mt-6 flex items-center justify-center gap-3 h-12 rounded-lg bg-[#040810] border border-slate-800">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <span
              key={i}
              className={`w-3 h-3 rounded-full transition-colors ${
                i < pin.length
                  ? "bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.75)]"
                  : i < 4
                    ? "bg-slate-700"
                    : "bg-slate-800/70"
              }`}
            />
          ))}
        </div>

        {error && (
          <p role="alert" className="mt-3 text-center text-xs font-medium text-rose-400">
            {error}
          </p>
        )}

        {/* Numeric keypad */}
        <div className="mt-5 grid grid-cols-3 gap-2.5">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9"].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => handleDigit(d)}
              className="h-12 rounded-lg bg-[#0b1422] border border-slate-800 text-lg font-mono font-medium text-slate-100 hover:border-sky-500/40 hover:bg-sky-500/10 transition-colors cursor-pointer"
            >
              {d}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setPin("");
              setError("");
            }}
            className="h-12 rounded-lg bg-[#0b1422] border border-slate-800 text-xs font-medium text-slate-400 hover:text-slate-100 hover:border-slate-600 transition-colors cursor-pointer"
          >
            Clear
          </button>
          <button
            type="button"
            onClick={() => handleDigit("0")}
            className="h-12 rounded-lg bg-[#0b1422] border border-slate-800 text-lg font-mono font-medium text-slate-100 hover:border-sky-500/40 hover:bg-sky-500/10 transition-colors cursor-pointer"
          >
            0
          </button>
          <button
            type="button"
            onClick={() => {
              setPin((prev) => prev.slice(0, -1));
              setError("");
            }}
            aria-label="Backspace"
            className="h-12 rounded-lg bg-[#0b1422] border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white hover:border-slate-600 transition-colors cursor-pointer"
          >
            <Delete className="w-4 h-4" />
          </button>
        </div>

        <button
          type="button"
          onClick={() => void handleSubmit()}
          disabled={busy || pin.length < 4}
          className="mt-5 w-full py-2.5 px-4 rounded-lg bg-sky-500 text-slate-950 font-semibold text-sm hover:bg-sky-400 disabled:opacity-40 disabled:cursor-not-allowed transition-colors cursor-pointer"
        >
          {busy
            ? "Verifying..."
            : mode === "setup"
              ? step === "enter"
                ? "Next"
                : "Save PIN"
              : "Verify PIN"}
        </button>

        <p className="mt-3 text-[11px] text-slate-500 text-center">
          Stored locally using salted PBKDF2-SHA256 hashing. Never sent to any server.
        </p>
      </div>
    </div>
  );
}
