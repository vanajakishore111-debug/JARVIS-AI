import { memo, useEffect, useRef, type MutableRefObject } from "react";
import type { CoreStatus } from "../types";

interface VoiceVisualizerProps {
  status: CoreStatus;
  micAnalyser: AnalyserNode | null;
  ttsAnalyser: AnalyserNode | null;
  speechPulseRef?: MutableRefObject<number>;
  muted: boolean;
  onCenterClick?: () => void;
}

interface StatePalette {
  core: string;
  mid: string;
  deep: string;
  glow: string;
  dim: string;
  wave: string;
  textClass: string;
}

const PALETTES: Record<CoreStatus, StatePalette> = {
  STANDBY: {
    core: "rgba(56, 189, 248, 0.85)",
    mid: "rgba(14, 165, 233, 0.48)",
    deep: "rgba(2, 132, 199, 0.26)",
    glow: "rgba(14, 165, 233, 0.22)",
    dim: "rgba(14, 165, 233, 0.08)",
    wave: "#38bdf8",
    textClass: "text-sky-200/95",
  },
  LISTENING: {
    core: "rgba(0, 224, 255, 1)",
    mid: "rgba(0, 174, 255, 0.78)",
    deep: "rgba(0, 102, 255, 0.42)",
    glow: "rgba(0, 212, 255, 0.42)",
    dim: "rgba(0, 180, 255, 0.16)",
    wave: "#00e0ff",
    textClass: "text-cyan-100",
  },
  VERIFYING: {
    core: "rgba(125, 211, 252, 1)",
    mid: "rgba(56, 189, 248, 0.85)",
    deep: "rgba(14, 165, 233, 0.48)",
    glow: "rgba(56, 189, 248, 0.46)",
    dim: "rgba(56, 189, 248, 0.2)",
    wave: "#7dd3fc",
    textClass: "text-sky-100",
  },
  THINKING: {
    core: "rgba(0, 196, 255, 1)",
    mid: "rgba(37, 99, 235, 0.82)",
    deep: "rgba(29, 78, 216, 0.48)",
    glow: "rgba(0, 160, 255, 0.42)",
    dim: "rgba(37, 99, 235, 0.18)",
    wave: "#38bdf8",
    textClass: "text-sky-100",
  },
  SPEAKING: {
    core: "rgba(165, 243, 252, 1)",
    mid: "rgba(0, 212, 255, 0.9)",
    deep: "rgba(2, 132, 199, 0.45)",
    glow: "rgba(0, 224, 255, 0.5)",
    dim: "rgba(0, 212, 255, 0.22)",
    wave: "#22d3ee",
    textClass: "text-cyan-50",
  },
};

const TWO_PI = Math.PI * 2;
const MAJOR_TICKS = 72;
const COS_TICKS = new Float32Array(MAJOR_TICKS);
const SIN_TICKS = new Float32Array(MAJOR_TICKS);
for (let i = 0; i < MAJOR_TICKS; i++) {
  const a = (i / MAJOR_TICKS) * TWO_PI;
  COS_TICKS[i] = Math.cos(a);
  SIN_TICKS[i] = Math.sin(a);
}

const BAR_COUNT = 72;
const COS_BARS = new Float32Array(BAR_COUNT);
const SIN_BARS = new Float32Array(BAR_COUNT);
for (let i = 0; i < BAR_COUNT; i++) {
  const a = (i / BAR_COUNT) * TWO_PI;
  COS_BARS[i] = Math.cos(a);
  SIN_BARS[i] = Math.sin(a);
}

const LOOP_PTS = 96;
const COS_LOOP = new Float32Array(LOOP_PTS + 1);
const SIN_LOOP = new Float32Array(LOOP_PTS + 1);
const THETA_LOOP = new Float32Array(LOOP_PTS + 1);
for (let i = 0; i <= LOOP_PTS; i++) {
  const t = (i / LOOP_PTS) * TWO_PI;
  THETA_LOOP[i] = t;
  COS_LOOP[i] = Math.cos(t);
  SIN_LOOP[i] = Math.sin(t);
}

function VoiceVisualizerBase({
  status,
  micAnalyser,
  ttsAnalyser,
  speechPulseRef,
  muted,
  onCenterClick,
}: VoiceVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const statusRef = useRef<CoreStatus>(status);
  const micAnalyserRef = useRef<AnalyserNode | null>(micAnalyser);
  const ttsAnalyserRef = useRef<AnalyserNode | null>(ttsAnalyser);
  const mutedRef = useRef(muted);
  const pulseRef = useRef<MutableRefObject<number> | undefined>(speechPulseRef);

  statusRef.current = status;
  micAnalyserRef.current = micAnalyser;
  ttsAnalyserRef.current = ttsAnalyser;
  mutedRef.current = muted;
  pulseRef.current = speechPulseRef;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: true, desynchronized: true });
    if (!ctx) return;

    const prefersReducedMotion =
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    let rafId = 0;
    let active = true;
    let phase = 0;
    let smoothedEnergy = 0;
    let width = 800;
    let height = 460;
    let cx = 400;
    let cy = 230;
    let baseRadius = 140;
    let lastResizeW = 0;
    let lastResizeH = 0;
    let cachedStatus: CoreStatus | null = null;
    let cachedBaseRadius = 0;
    let cachedCoreFill: CanvasGradient | null = null;

    const freqData = new Uint8Array(256);
    const timeData = new Uint8Array(256);

    const resize = () => {
      const parent = canvas.parentElement;
      const w = Math.max(1, parent ? parent.clientWidth : window.innerWidth);
      const h = Math.max(1, parent ? parent.clientHeight : Math.min(window.innerHeight * 0.58, 500));
      if (w === lastResizeW && h === lastResizeH) return;
      lastResizeW = w;
      lastResizeH = h;
      width = w;
      height = h;
      cx = w * 0.5;
      cy = h * 0.5;
      baseRadius = Math.max(96, Math.min(w * 0.25, h * 0.34, 152));
      const rawDpr = window.devicePixelRatio || 1;
      const dpr = Math.min(rawDpr, w < 640 ? 1.5 : 1.75);
      canvas.width = Math.floor(w * dpr);
      canvas.height = Math.floor(h * dpr);
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      cachedCoreFill = null;
    };

    resize();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(resize) : null;
    if (ro && canvas.parentElement) ro.observe(canvas.parentElement);
    window.addEventListener("resize", resize);

    // Lightweight dual-pass halo arc (replaces GPU-heavy shadowBlur for smooth mobile FPS)
    const drawArcRing = (
      radius: number,
      segments: number,
      lineWidth: number,
      rotation: number,
      gapRatio: number,
      stroke: string,
      alpha: number,
      haloColor?: string
    ) => {
      const segLen = TWO_PI / segments;
      ctx.lineCap = "round";
      if (haloColor) {
        ctx.strokeStyle = haloColor;
        ctx.lineWidth = lineWidth + 5;
        ctx.globalAlpha = alpha * 0.22;
        ctx.beginPath();
        for (let i = 0; i < segments; i++) {
          const start = rotation + i * segLen;
          ctx.moveTo(cx + Math.cos(start) * radius, cy + Math.sin(start) * radius);
          ctx.arc(cx, cy, radius, start, start + segLen * (1 - gapRatio));
        }
        ctx.stroke();
      }
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lineWidth;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      for (let i = 0; i < segments; i++) {
        const start = rotation + i * segLen;
        ctx.moveTo(cx + Math.cos(start) * radius, cy + Math.sin(start) * radius);
        ctx.arc(cx, cy, radius, start, start + segLen * (1 - gapRatio));
      }
      ctx.stroke();
    };

    const drawFrame = () => {
      if (!active || document.hidden) {
        rafId = 0;
        return;
      }

      const curStatus = statusRef.current;
      const palette = PALETTES[curStatus];
      const activeAnalyser =
        curStatus === "SPEAKING"
          ? ttsAnalyserRef.current
          : !mutedRef.current
            ? micAnalyserRef.current
            : null;
      const spRef = pulseRef.current;

      let rawEnergy = 0;
      if (activeAnalyser) {
        activeAnalyser.getByteFrequencyData(freqData);
        activeAnalyser.getByteTimeDomainData(timeData);
        let sum = 0;
        const bins = 96;
        for (let i = 0; i < bins; i++) sum += freqData[i];
        rawEnergy = sum / (bins * 255);
      } else if (curStatus === "SPEAKING" && spRef) {
        const pulse = Math.max(0, Math.min(1, spRef.current));
        spRef.current = pulse * 0.92;
        const p3 = phase * 3.1;
        const p45 = phase * 4.5;
        for (let i = 0; i < 128; i++) {
          const band = 0.55 + 0.45 * Math.sin(p3 + i * 0.28);
          freqData[i] = (pulse * 195 * band) | 0;
          timeData[i] = (128 + pulse * 42 * Math.sin(p45 + i * 0.18)) | 0;
        }
        rawEnergy = pulse * 0.65;
      } else {
        const baseFreq = curStatus === "THINKING" ? 24 : curStatus === "VERIFYING" ? 20 : 8;
        const baseWave = curStatus === "THINKING" ? 5 : curStatus === "VERIFYING" ? 4 : 1.5;
        const p21 = phase * 2.1;
        const p24 = phase * 2.4;
        for (let i = 0; i < 128; i++) {
          freqData[i] = (baseFreq + 7 * Math.sin(p21 + i * 0.22)) | 0;
          timeData[i] = (128 + baseWave * Math.sin(p24 + i * 0.14)) | 0;
        }
        rawEnergy =
          curStatus === "THINKING"
            ? 0.2
            : curStatus === "VERIFYING"
              ? 0.16
              : curStatus === "LISTENING"
                ? 0.08
                : 0.02;
      }

      smoothedEnergy += (rawEnergy - smoothedEnergy) * 0.2;

      const speed = prefersReducedMotion
        ? 0.002
        : curStatus === "VERIFYING"
          ? 0.032
          : curStatus === "THINKING"
            ? 0.026
            : curStatus === "SPEAKING"
              ? 0.022
              : curStatus === "LISTENING"
                ? 0.015
                : 0.007;
      phase += speed;

      ctx.clearRect(0, 0, width, height);

      // 1. Deep holographic radial core lighting
      const haloRadius = baseRadius * (2.15 + smoothedEnergy * 0.55);
      const halo = ctx.createRadialGradient(cx, cy, baseRadius * 0.18, cx, cy, haloRadius);
      halo.addColorStop(0, palette.glow);
      halo.addColorStop(0.38, palette.dim);
      halo.addColorStop(1, "rgba(0, 0, 0, 0)");
      ctx.globalAlpha = 1;
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(cx, cy, haloRadius, 0, TWO_PI);
      ctx.fill();

      // 2. Full-width sweeping holographic horizon baseline & electric-blue audio waves
      const waveSpan = Math.max(0, cx - baseRadius - 20);
      if (waveSpan > 40) {
        ctx.strokeStyle = palette.mid;
        ctx.globalAlpha = 0.16;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(cx - baseRadius - waveSpan, cy);
        ctx.lineTo(cx - baseRadius - 12, cy);
        ctx.moveTo(cx + baseRadius + 12, cy);
        ctx.lineTo(cx + baseRadius + waveSpan, cy);
        ctx.stroke();

        const isActiveWave =
          curStatus === "LISTENING" || curStatus === "SPEAKING" || curStatus === "THINKING";
        const waveLayers = width < 640 ? (isActiveWave ? 2 : 1) : isActiveWave ? 3 : 2;
        const steps = width < 640 ? 36 : 52;

        for (const side of [-1, 1]) {
          for (let l = 0; l < waveLayers; l++) {
            const ampScale =
              (1 - l * 0.22) *
              (curStatus === "SPEAKING"
                ? 1.55
                : curStatus === "LISTENING"
                  ? 1.18 + smoothedEnergy * 1.1
                  : curStatus === "THINKING"
                    ? 0.72
                    : 0.28);
            const alpha = (isActiveWave ? 0.78 : 0.28) - l * 0.18;
            if (alpha <= 0.04) continue;

            ctx.beginPath();
            for (let s = 0; s <= steps; s++) {
              const t = s / steps;
              const x = cx + side * (baseRadius + 18 + t * waveSpan);
              const env = Math.sin(t * Math.PI);
              const tIdx = Math.floor((t * 0.75 + l * 0.08) * 128) & 127;
              const live = (timeData[tIdx] - 128) / 128;
              const harm =
                Math.sin(t * (12 + l * 3) - phase * (3.2 + l * 0.9) * side) *
                (0.16 + smoothedEnergy * 0.92);
              const y = cy + (live * 1.1 + harm * 0.7) * 44 * env * ampScale;
              if (s === 0) ctx.moveTo(x, y);
              else ctx.lineTo(x, y);
            }
            ctx.strokeStyle = palette.wave;
            if (l === 0 && isActiveWave) {
              ctx.globalAlpha = alpha * 0.2;
              ctx.lineWidth = 5;
              ctx.stroke();
            }
            ctx.globalAlpha = alpha;
            ctx.lineWidth = l === 0 ? 1.85 : 1.05;
            ctx.stroke();
          }
        }
      }

      // 3. Outer precision compass ring with batched degree hairlines
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(phase * 0.18);
      const outerR = baseRadius * 1.32;
      ctx.strokeStyle = palette.mid;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(0, 0, outerR, 0, TWO_PI);
      ctx.stroke();

      // Batch major ticks
      ctx.beginPath();
      for (let i = 0; i < MAJOR_TICKS; i += 6) {
        const c = COS_TICKS[i];
        const s = SIN_TICKS[i];
        ctx.moveTo(c * (outerR - 10), s * (outerR - 10));
        ctx.lineTo(c * (outerR + 4), s * (outerR + 4));
      }
      ctx.strokeStyle = palette.core;
      ctx.globalAlpha = 0.58;
      ctx.lineWidth = 1.4;
      ctx.stroke();

      // Batch minor ticks
      ctx.beginPath();
      for (let i = 0; i < MAJOR_TICKS; i++) {
        if (i % 6 === 0) continue;
        const innerOff = i % 3 === 0 ? 6 : 3;
        const c = COS_TICKS[i];
        const s = SIN_TICKS[i];
        ctx.moveTo(c * (outerR - innerOff), s * (outerR - innerOff));
        ctx.lineTo(c * outerR, s * outerR);
      }
      ctx.strokeStyle = palette.mid;
      ctx.globalAlpha = 0.22;
      ctx.lineWidth = 0.8;
      ctx.stroke();
      ctx.restore();

      // 4. Batched reactive radial spectrum bars orbiting the core
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(-phase * 0.22);
      const barInner = baseRadius * 1.07;
      const isReactive = curStatus === "LISTENING" || curStatus === "SPEAKING";
      ctx.lineWidth = 1.7;
      for (let parity = 0; parity < 2; parity++) {
        ctx.beginPath();
        for (let i = parity; i < BAR_COUNT; i += 2) {
          const mirrorIdx = i < BAR_COUNT / 2 ? i : BAR_COUNT - i;
          const bin = freqData[((mirrorIdx / (BAR_COUNT / 2)) * 96) | 0] || 0;
          const norm = bin / 255;
          const barLen = isReactive
            ? 4 + norm * baseRadius * 0.26
            : 3 + norm * baseRadius * 0.08;
          const c = COS_BARS[i];
          const s = SIN_BARS[i];
          ctx.moveTo(c * barInner, s * barInner);
          ctx.lineTo(c * (barInner + barLen), s * (barInner + barLen));
        }
        ctx.strokeStyle = parity === 0 ? palette.core : palette.mid;
        ctx.globalAlpha = isReactive ? 0.56 + smoothedEnergy * 0.34 : 0.25;
        ctx.stroke();
      }
      ctx.restore();

      // 5. Layered Iron Man JARVIS counter-rotating holographic rings
      drawArcRing(baseRadius * 1.03, 4, 2.2, -phase * 0.65, 0.24, palette.core, 0.9, palette.wave);
      drawArcRing(baseRadius * 0.93, 3, 4.5, phase * 0.95, 0.36, palette.mid, 0.62);
      drawArcRing(baseRadius * 0.85, 8, 1.5, -phase * 1.3, 0.42, palette.core, 0.78);
      drawArcRing(
        baseRadius * 0.76,
        curStatus === "VERIFYING" ? 2 : 6,
        curStatus === "VERIFYING" ? 3.2 : 2,
        phase * (curStatus === "VERIFYING" ? 2.4 : 1.15),
        curStatus === "VERIFYING" ? 0.35 : 0.26,
        palette.core,
        0.86,
        palette.wave
      );

      // Subtle thin solid hairline ring enclosing the core
      ctx.strokeStyle = palette.deep;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 0.69, 0, TWO_PI);
      ctx.stroke();

      // 6. Living circular voice-wave membrane inside the core
      const energyBoost =
        curStatus === "SPEAKING"
          ? 1.35
          : curStatus === "LISTENING"
            ? 1.1
            : curStatus === "THINKING"
              ? 0.65
              : 0.25;
      const rippleAmp = curStatus === "VERIFYING" ? 4.5 : 2.2;
      const p31 = phase * 3.1;
      ctx.beginPath();
      for (let i = 0; i <= LOOP_PTS; i++) {
        const bin = freqData[i % 96] || 0;
        const tVal = (timeData[i & 127] - 128) / 128;
        const ripple =
          (bin / 255) * 14 * energyBoost +
          tVal * 10 * energyBoost +
          Math.sin(THETA_LOOP[i] * 6 + p31) * rippleAmp;
        const r = baseRadius * 0.56 + ripple;
        const x = cx + COS_LOOP[i] * r;
        const y = cy + SIN_LOOP[i] * r;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.strokeStyle = palette.wave;
      ctx.globalAlpha = 0.2;
      ctx.lineWidth = 8;
      ctx.stroke();
      ctx.strokeStyle = palette.core;
      ctx.globalAlpha = 1;
      ctx.lineWidth = 2.1;
      ctx.stroke();

      // 7. Inner dark translucent core chamber with cached gradient
      if (!cachedCoreFill || cachedStatus !== curStatus || cachedBaseRadius !== baseRadius) {
        cachedStatus = curStatus;
        cachedBaseRadius = baseRadius;
        const grad = ctx.createRadialGradient(
          cx,
          cy,
          baseRadius * 0.04,
          cx,
          cy,
          baseRadius * 0.55
        );
        grad.addColorStop(0, palette.dim);
        grad.addColorStop(0.68, "rgba(0, 10, 24, 0.78)");
        grad.addColorStop(1, "rgba(0, 24, 52, 0.94)");
        cachedCoreFill = grad;
      }
      ctx.fillStyle = cachedCoreFill;
      ctx.beginPath();
      ctx.arc(cx, cy, baseRadius * 0.53, 0, TWO_PI);
      ctx.fill();

      // Sweeping orbital glint nodes
      if (curStatus === "THINKING" || curStatus === "VERIFYING" || curStatus === "SPEAKING") {
        ctx.fillStyle = palette.core;
        for (let n = 0; n < 3; n++) {
          const ang = phase * (1.8 + n * 0.55) + n * (TWO_PI / 3);
          const orbR = baseRadius * (0.93 + (n % 2) * 0.1);
          const nx = cx + Math.cos(ang) * orbR;
          const ny = cy + Math.sin(ang) * orbR;
          ctx.globalAlpha = 0.25;
          ctx.beginPath();
          ctx.arc(nx, ny, 6, 0, TWO_PI);
          ctx.fill();
          ctx.globalAlpha = 1;
          ctx.beginPath();
          ctx.arc(nx, ny, 2.4, 0, TWO_PI);
          ctx.fill();
        }
      }

      rafId = requestAnimationFrame(drawFrame);
    };

    const handleVisibility = () => {
      if (!document.hidden && active && rafId === 0) {
        rafId = requestAnimationFrame(drawFrame);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);

    rafId = requestAnimationFrame(drawFrame);

    return () => {
      active = false;
      if (rafId) cancelAnimationFrame(rafId);
      ro?.disconnect();
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  const palette = PALETTES[status];

  return (
    <div className="relative w-full h-[360px] sm:h-[430px] lg:h-[490px] flex items-center justify-center select-none will-change-transform">
      <canvas ref={canvasRef} className="block w-full h-full" />
      <button
        type="button"
        onClick={onCenterClick}
        aria-label={
          status === "SPEAKING"
            ? "Stop speaking"
            : muted
              ? "Unmute microphone"
              : "Mute microphone"
        }
        className="absolute flex items-center justify-center w-[132px] h-[132px] sm:w-[156px] sm:h-[156px] rounded-full bg-transparent text-center cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 transition-transform duration-150 hover:scale-[1.03] active:scale-[0.97]"
      >
        <span
          className={`font-display text-sm sm:text-base font-semibold tracking-[0.26em] jarvis-core-text-glow ${palette.textClass}`}
        >
          {status}
        </span>
      </button>
    </div>
  );
}

export const VoiceVisualizer = memo(VoiceVisualizerBase);
