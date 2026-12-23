import type {
  AcousticVector,
  BrowserCapabilities,
  VerificationResult,
  VoiceSampleRecord,
} from "../types";

const TARGET_SAMPLE_RATE = 16000;
const FRAME_SIZE = 512; // 32ms @ 16kHz
const HOP_SIZE = 256; // 16ms hop
const NUM_MEL_FILTERS = 26;
const NUM_MFCC = 20;

export function detectBrowserCapabilities(): BrowserCapabilities {
  const win = window as unknown as Record<string, unknown>;
  return {
    hasMediaDevices: Boolean(navigator.mediaDevices?.getUserMedia),
    hasAudioContext: Boolean(window.AudioContext || win.webkitAudioContext),
    hasMediaRecorder: typeof window.MediaRecorder !== "undefined",
    hasSpeechRecognition: Boolean(win.SpeechRecognition || win.webkitSpeechRecognition),
    hasSpeechSynthesis: typeof window.speechSynthesis !== "undefined",
    hasSubtleCrypto: Boolean(window.crypto?.subtle),
    hasIndexedDB: typeof window.indexedDB !== "undefined",
  };
}

export function createAudioContext(): AudioContext {
  const win = window as unknown as { webkitAudioContext?: typeof AudioContext };
  const Ctx = window.AudioContext || win.webkitAudioContext;
  if (!Ctx) {
    throw new Error("Web Audio API is unavailable in this browser.");
  }
  return new Ctx();
}

export function matchesWakePhrase(transcript: string): {
  matched: boolean;
  remainder: string;
} {
  const normalized = transcript.trim();
  const lower = normalized.toLowerCase();

  // English & phonetic/Tamil speech-recognition variants of "Hey JARVIS" / "Hello JARVIS"
  const patterns = [
    /(?:^|\b)(?:hey|hay|hi|hello|halo|ok|okay|yo|dear)\s+(?:jarvis|jarvish|jarves|jarvesh|javis|jarviss|jervish|charvis|charvish|jar\s+vis|service)\b[,.:;!?]?\s*/i,
    /(?:^|\b)(?:jarvis|jarvish|jarves|javis|jarviss|charvis)\b[,.:;!?]?\s*/i,
    /(?:ஹே|ஹலோ|வணக்கம்|ஏய்|ஓகே)?\s*(?:ஜார்விஸ்|ஜார்விஷ்|ஜாவிஸ்|சார்விஸ்|ஜர்விஸ்|ஜாவிஷ்)[,.:;!?]?\s*/i,
  ];

  for (const regex of patterns) {
    const match = regex.exec(normalized);
    if (match && match.index !== undefined) {
      const before = normalized.slice(0, match.index).trim();
      const after = normalized.slice(match.index + match[0].length).trim();
      const remainder = [before, after].filter(Boolean).join(" ").trim();
      // If the user only said a greeting like "hello" / "hi" before "jarvis", treat as pure wake greeting
      const cleanedRemainder = /^(?:hey|hay|hi|hello|ok|okay|vanakkam|வணக்கம்|ஹலோ)[,.:;!?\s]*$/i.test(remainder)
        ? ""
        : remainder;
      return { matched: true, remainder: cleanedRemainder };
    }
  }

  // Soft check if transcript contains "jarv" (common ASR truncation)
  const softMatch = /\bjarv\w*\b/i.exec(lower);
  if (softMatch && softMatch.index !== undefined) {
    const before = normalized.slice(0, softMatch.index).trim();
    const after = normalized.slice(softMatch.index + softMatch[0].length).replace(/^[,.:;!?\s]+/, "").trim();
    const remainder = [before, after].filter(Boolean).join(" ").trim();
    const cleanedRemainder = /^(?:hey|hay|hi|hello|ok|okay)[,.:;!?\s]*$/i.test(remainder) ? "" : remainder;
    return { matched: true, remainder: cleanedRemainder };
  }

  return { matched: false, remainder: "" };
}

export function isLikelyPersonalCommand(text: string): boolean {
  const t = text.toLowerCase();
  const patterns = [
    /\b(my|private|personal|secret|vault|saved)\s+(note|notes|reminder|reminders|task|tasks|goal|goals|schedule|diary|plan|data|info|list)\b/,
    /\b(remind me|add a note|save a note|take a note|note that|delete my|show my|read my|list my|unlock|lock session)\b/,
    /\b(re-enroll|reenroll|delete.*voice|wipe.*voice|voice sample|change.*pin)\b/,
    /\b(who am i|what is my name|my study goals|my progress)\b/,
    // Tamil personal/private keywords
    /(என்|எனது|தனிப்பட்ட|ரகசிய)\s*(குறிப்பு|குறிப்புகள்|நினைவூட்டல்|இலக்கு|திட்டம்|வேலை)/,
    /(நினைவூட்டு|குறிப்பெடுத்து|குறிப்பு சேர்|குரல் மாதிரி|பூட்டு)/,
  ];
  return patterns.some((rx) => rx.test(t));
}

function hzToMel(hz: number): number {
  return 2595 * Math.log10(1 + hz / 700);
}

function melToHz(mel: number): number {
  return 700 * (Math.pow(10, mel / 2595) - 1);
}

// Precompute Hamming window
const HAMMING = new Float32Array(FRAME_SIZE);
for (let i = 0; i < FRAME_SIZE; i++) {
  HAMMING[i] = 0.54 - 0.46 * Math.cos((2 * Math.PI * i) / (FRAME_SIZE - 1));
}

// Precompute Mel filterbank for 512-pt FFT @ 16kHz
function buildMelFilterbank(): Float32Array[] {
  const numBins = FRAME_SIZE / 2 + 1;
  const fMin = 80;
  const fMax = 7600;
  const melMin = hzToMel(fMin);
  const melMax = hzToMel(fMax);
  const points: number[] = [];
  for (let i = 0; i < NUM_MEL_FILTERS + 2; i++) {
    const mel = melMin + ((melMax - melMin) * i) / (NUM_MEL_FILTERS + 1);
    points.push(Math.floor(((FRAME_SIZE + 1) * melToHz(mel)) / TARGET_SAMPLE_RATE));
  }

  const filters: Float32Array[] = [];
  for (let m = 1; m <= NUM_MEL_FILTERS; m++) {
    const filter = new Float32Array(numBins);
    const left = points[m - 1];
    const center = points[m];
    const right = points[m + 1];
    for (let k = left; k < center; k++) {
      if (k >= 0 && k < numBins && center !== left) {
        filter[k] = (k - left) / (center - left);
      }
    }
    for (let k = center; k < right; k++) {
      if (k >= 0 && k < numBins && right !== center) {
        filter[k] = (right - k) / (right - center);
      }
    }
    filters.push(filter);
  }
  return filters;
}

const MEL_FILTERS = buildMelFilterbank();

// Precompute DCT-II matrix for MFCC
const DCT_MATRIX: Float32Array[] = [];
for (let c = 0; c < NUM_MFCC; c++) {
  const row = new Float32Array(NUM_MEL_FILTERS);
  const scale = c === 0 ? Math.sqrt(1 / NUM_MEL_FILTERS) : Math.sqrt(2 / NUM_MEL_FILTERS);
  for (let m = 0; m < NUM_MEL_FILTERS; m++) {
    row[m] = scale * Math.cos((Math.PI * c * (m + 0.5)) / NUM_MEL_FILTERS);
  }
  DCT_MATRIX.push(row);
}

// In-place radix-2 Cooley-Tukey FFT
function fft(real: Float32Array, imag: Float32Array): void {
  const n = real.length;
  let j = 0;
  for (let i = 0; i < n; i++) {
    if (i < j) {
      const tr = real[i];
      real[i] = real[j];
      real[j] = tr;
      const ti = imag[i];
      imag[i] = imag[j];
      imag[j] = ti;
    }
    let m = n >> 1;
    while (m >= 1 && j >= m) {
      j -= m;
      m >>= 1;
    }
    j += m;
  }

  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angleStep = (-2 * Math.PI) / len;
    const wCos = Math.cos(angleStep);
    const wSin = Math.sin(angleStep);
    for (let i = 0; i < n; i += len) {
      let curCos = 1;
      let curSin = 0;
      for (let k = 0; k < half; k++) {
        const evenIdx = i + k;
        const oddIdx = evenIdx + half;
        const tReal = curCos * real[oddIdx] - curSin * imag[oddIdx];
        const tImag = curCos * imag[oddIdx] + curSin * real[oddIdx];
        real[oddIdx] = real[evenIdx] - tReal;
        imag[oddIdx] = imag[evenIdx] - tImag;
        real[evenIdx] += tReal;
        imag[evenIdx] += tImag;
        const nextCos = curCos * wCos - curSin * wSin;
        curSin = curCos * wSin + curSin * wCos;
        curCos = nextCos;
      }
    }
  }
}

export function resampleTo16k(samples: Float32Array, inputSampleRate: number): Float32Array {
  if (inputSampleRate === TARGET_SAMPLE_RATE) return samples;
  const ratio = inputSampleRate / TARGET_SAMPLE_RATE;
  const outLength = Math.max(1, Math.floor(samples.length / ratio));
  const out = new Float32Array(outLength);
  for (let i = 0; i < outLength; i++) {
    const srcIdx = i * ratio;
    const low = Math.floor(srcIdx);
    const high = Math.min(samples.length - 1, low + 1);
    const frac = srcIdx - low;
    out[i] = samples[low] * (1 - frac) + samples[high] * frac;
  }
  return out;
}

function estimatePitchHz(frame: Float32Array, sampleRate: number): number {
  // Autocorrelation pitch tracker in human vocal fundamental range (70Hz - 380Hz)
  const minLag = Math.floor(sampleRate / 380);
  const maxLag = Math.min(frame.length - 1, Math.floor(sampleRate / 70));
  let energy0 = 0;
  for (let i = 0; i < frame.length; i++) energy0 += frame[i] * frame[i];
  if (energy0 < 1e-4) return 0;

  let bestLag = 0;
  let bestCorr = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let corr = 0;
    let e1 = 0;
    let e2 = 0;
    const count = frame.length - lag;
    for (let i = 0; i < count; i++) {
      const a = frame[i];
      const b = frame[i + lag];
      corr += a * b;
      e1 += a * a;
      e2 += b * b;
    }
    const norm = e1 > 0 && e2 > 0 ? corr / Math.sqrt(e1 * e2) : 0;
    if (norm > bestCorr) {
      bestCorr = norm;
      bestLag = lag;
    }
  }
  // Require strong periodicity so unvoiced fricatives/noise don't pollute F0
  if (bestCorr < 0.42 || bestLag === 0) return 0;
  return sampleRate / bestLag;
}

function l2Normalize(vec: number[]): number[] {
  let sumSq = 0;
  for (let i = 0; i < vec.length; i++) sumSq += vec[i] * vec[i];
  const norm = Math.sqrt(sumSq);
  if (norm < 1e-8) return vec.map(() => 0);
  return vec.map((v) => v / norm);
}

export function extractAcousticVector(
  rawSamples: Float32Array,
  inputSampleRate: number
): AcousticVector | null {
  const resampled = resampleTo16k(rawSamples, inputSampleRate);
  const durationSec = resampled.length / TARGET_SAMPLE_RATE;
  if (resampled.length < FRAME_SIZE * 4) return null;

  // Compute global RMS & adaptive noise-floor threshold
  const frameEnergies: number[] = [];
  for (let offset = 0; offset + FRAME_SIZE <= resampled.length; offset += HOP_SIZE) {
    let sum = 0;
    for (let i = 0; i < FRAME_SIZE; i++) {
      const s = resampled[offset + i];
      sum += s * s;
    }
    frameEnergies.push(Math.sqrt(sum / FRAME_SIZE));
  }
  if (frameEnergies.length < 4) return null;

  const sortedEnergies = [...frameEnergies].sort((a, b) => a - b);
  const noiseFloor = sortedEnergies[Math.floor(sortedEnergies.length * 0.2)] || 0.002;
  const peakRms = sortedEnergies[sortedEnergies.length - 1] || 0.01;
  const vadThreshold = Math.max(0.012, noiseFloor * 2.4, peakRms * 0.14);

  const mfccFrames: number[][] = [];
  const pitches: number[] = [];
  const centroids: number[] = [];
  const zcrs: number[] = [];
  const real = new Float32Array(FRAME_SIZE);
  const imag = new Float32Array(FRAME_SIZE);
  const rawFrame = new Float32Array(FRAME_SIZE);
  const power = new Float32Array(FRAME_SIZE / 2 + 1);
  const melLog = new Float32Array(NUM_MEL_FILTERS);

  let frameIdx = 0;
  for (let offset = 0; offset + FRAME_SIZE <= resampled.length; offset += HOP_SIZE) {
    const rms = frameEnergies[frameIdx++];
    if (rms < vadThreshold) continue;

    // Copy raw frame for pitch/ZCR and apply pre-emphasis + Hamming for MFCC
    let zeroCrossings = 0;
    for (let i = 0; i < FRAME_SIZE; i++) {
      const s = resampled[offset + i];
      rawFrame[i] = s;
      if (i > 0 && ((s >= 0 && rawFrame[i - 1] < 0) || (s < 0 && rawFrame[i - 1] >= 0))) {
        zeroCrossings++;
      }
      const prev = offset + i > 0 ? resampled[offset + i - 1] : 0;
      const preEmph = s - 0.97 * prev;
      real[i] = preEmph * HAMMING[i];
      imag[i] = 0;
    }

    const zcr = zeroCrossings / FRAME_SIZE;
    // Skip sharp unvoiced noise bursts with extreme ZCR for speaker timbre stability
    fft(real, imag);

    let magSum = 0;
    let weightedFreqSum = 0;
    const nyquistBins = FRAME_SIZE / 2 + 1;
    for (let k = 0; k < nyquistBins; k++) {
      const p = real[k] * real[k] + imag[k] * imag[k];
      power[k] = p;
      const mag = Math.sqrt(p);
      magSum += mag;
      weightedFreqSum += mag * ((k * TARGET_SAMPLE_RATE) / FRAME_SIZE);
    }

    const centroid = magSum > 1e-6 ? weightedFreqSum / magSum : 0;

    // Mel filterbank energies
    for (let m = 0; m < NUM_MEL_FILTERS; m++) {
      let sum = 0;
      const filter = MEL_FILTERS[m];
      for (let k = 0; k < nyquistBins; k++) {
        sum += power[k] * filter[k];
      }
      melLog[m] = Math.log(Math.max(sum, 1e-10));
    }

    // DCT-II -> MFCC (discard c0 energy for loudness invariance; keep c1..c19 + shifted c0 energy)
    const coeffs = new Array<number>(NUM_MFCC);
    for (let c = 0; c < NUM_MFCC; c++) {
      let acc = 0;
      const row = DCT_MATRIX[c];
      for (let m = 0; m < NUM_MEL_FILTERS; m++) acc += row[m] * melLog[m];
      coeffs[c] = acc;
    }

    mfccFrames.push(coeffs);
    centroids.push(centroid);
    zcrs.push(zcr);

    const pitch = estimatePitchHz(rawFrame, TARGET_SAMPLE_RATE);
    if (pitch > 0) pitches.push(pitch);
  }

  // Need enough active speech frames to produce a trustworthy speaker vector
  if (mfccFrames.length < 10) return null;

  // Compute utterance mean & std of MFCCs (with CMN weight on vocal-tract formants c1..c19)
  const means = new Array<number>(NUM_MFCC).fill(0);
  const stds = new Array<number>(NUM_MFCC).fill(0);
  for (const frame of mfccFrames) {
    for (let c = 0; c < NUM_MFCC; c++) means[c] += frame[c];
  }
  for (let c = 0; c < NUM_MFCC; c++) means[c] /= mfccFrames.length;
  for (const frame of mfccFrames) {
    for (let c = 0; c < NUM_MFCC; c++) {
      const diff = frame[c] - means[c];
      stds[c] += diff * diff;
    }
  }
  for (let c = 0; c < NUM_MFCC; c++) stds[c] = Math.sqrt(stds[c] / mfccFrames.length);

  // Exclude raw overall loudness (c0 mean) from speaker vector so speaking softer/louder doesn't break match
  const timbreMean = means.slice(1).map((v, idx) => {
    // Emphasize lower-mid formant coefficients (c1..c13) where vocal tract identity concentrates
    const weight = idx < 13 ? 1.2 : 0.75;
    return v * weight;
  });
  const timbreStd = stds.slice(1).map((v) => v * 0.45);

  const meanCentroid = centroids.reduce((a, b) => a + b, 0) / centroids.length;
  const meanZcr = zcrs.reduce((a, b) => a + b, 0) / zcrs.length;

  let meanPitch = 0;
  let pitchStd = 0;
  if (pitches.length >= 3) {
    // Trim top/bottom 10% outlier pitch detections
    const sp = [...pitches].sort((a, b) => a - b);
    const lo = Math.floor(sp.length * 0.1);
    const hi = Math.max(lo + 1, Math.ceil(sp.length * 0.9));
    const trimmed = sp.slice(lo, hi);
    meanPitch = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
    const varP = trimmed.reduce((a, b) => a + (b - meanPitch) * (b - meanPitch), 0) / trimmed.length;
    pitchStd = Math.sqrt(varP);
  }

  // Build normalized combined vector
  const rawVector = [
    ...l2Normalize(timbreMean).map((v) => v * 0.78),
    ...l2Normalize(timbreStd).map((v) => v * 0.32),
    (meanCentroid / 4000) * 0.18,
    meanZcr * 0.12,
    (meanPitch / 300) * 0.22,
  ];
  const vector = l2Normalize(rawVector);

  const snrEstimate = Math.min(1, Math.max(0, Math.log10(peakRms / Math.max(noiseFloor, 0.0005)) / 1.8));
  const frameScore = Math.min(1, mfccFrames.length / 45);
  const qualityScore = Math.round((snrEstimate * 0.55 + frameScore * 0.45) * 100) / 100;

  return {
    vector,
    meanPitchHz: Math.round(meanPitch * 10) / 10,
    pitchStdHz: Math.round(pitchStd * 10) / 10,
    spectralCentroidHz: Math.round(meanCentroid),
    zcr: Math.round(meanZcr * 1000) / 1000,
    voicedFrames: mfccFrames.length,
    durationSec: Math.round(durationSec * 100) / 100,
    qualityScore,
  };
}

export async function decodeBlobToAcousticVector(blob: Blob): Promise<AcousticVector | null> {
  const ctx = createAudioContext();
  try {
    const arrayBuffer = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    // Mix down to mono
    const length = audioBuffer.length;
    const mono = new Float32Array(length);
    const channels = audioBuffer.numberOfChannels;
    for (let ch = 0; ch < channels; ch++) {
      const data = audioBuffer.getChannelData(ch);
      for (let i = 0; i < length; i++) mono[i] += data[i] / channels;
    }
    return extractAcousticVector(mono, audioBuffer.sampleRate);
  } finally {
    await ctx.close().catch(() => {});
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  const len = Math.min(a.length, b.length);
  if (len === 0) return 0;
  let dot = 0;
  let magA = 0;
  let magB = 0;
  for (let i = 0; i < len; i++) {
    dot += a[i] * b[i];
    magA += a[i] * a[i];
    magB += b[i] * b[i];
  }
  const denom = Math.sqrt(magA) * Math.sqrt(magB);
  return denom > 1e-8 ? dot / denom : 0;
}

export function verifySpeakerAgainstSamples(
  probe: AcousticVector,
  samples: VoiceSampleRecord[],
  threshold: number
): VerificationResult {
  const timestamp = Date.now();
  if (!samples.length) {
    return {
      verified: false,
      score: 0,
      cosineScore: 0,
      pitchMatchScore: 0,
      threshold,
      reason: "No enrolled voice samples found. Please enroll your voice first.",
      timestamp,
      unavailable: true,
    };
  }

  // Compute enrolled owner centroid
  const dim = samples[0].vector.vector.length;
  const centroid = new Array<number>(dim).fill(0);
  let pitchSum = 0;
  let pitchCount = 0;
  let centroidSum = 0;

  for (const sample of samples) {
    const vec = sample.vector.vector;
    for (let i = 0; i < dim; i++) centroid[i] += vec[i] || 0;
    if (sample.vector.meanPitchHz > 0) {
      pitchSum += sample.vector.meanPitchHz;
      pitchCount++;
    }
    centroidSum += sample.vector.spectralCentroidHz;
  }
  const normalizedCentroid = l2Normalize(centroid);

  const centroidCosine = cosineSimilarity(probe.vector, normalizedCentroid);
  let bestSampleCosine = 0;
  for (const sample of samples) {
    const sim = cosineSimilarity(probe.vector, sample.vector.vector);
    if (sim > bestSampleCosine) bestSampleCosine = sim;
  }

  // Combine centroid similarity (generalizes across samples) with best sample match
  const rawCosine = centroidCosine * 0.65 + bestSampleCosine * 0.35;
  // Map cosine similarity [-1,1] cleanly to positive acoustic confidence range [0,1]
  const cosineScore = Math.max(0, Math.min(1, rawCosine));

  // Fundamental pitch consistency score (penalizes clearly different voice register)
  let pitchMatchScore = 0.72; // neutral if unvoiced
  if (pitchCount > 0 && probe.meanPitchHz > 0) {
    const ownerPitch = pitchSum / pitchCount;
    const relDiff = Math.abs(probe.meanPitchHz - ownerPitch) / Math.max(ownerPitch, 80);
    // Gaussian decay around owner's pitch
    pitchMatchScore = Math.exp(-(relDiff * relDiff) / (2 * 0.24 * 0.24));
  }

  // Spectral brightness consistency
  const ownerSpecCentroid = centroidSum / samples.length;
  const specRelDiff =
    Math.abs(probe.spectralCentroidHz - ownerSpecCentroid) / Math.max(ownerSpecCentroid, 500);
  const specMatchScore = Math.exp(-(specRelDiff * specRelDiff) / (2 * 0.42 * 0.42));

  const composite =
    cosineScore * 0.72 + pitchMatchScore * 0.18 + specMatchScore * 0.10;
  const roundedScore = Math.round(composite * 1000) / 1000;
  const verified = roundedScore >= threshold && probe.voicedFrames >= 10;

  let reason: string;
  if (probe.voicedFrames < 10) {
    reason = "Audio clip too short or quiet to verify reliably.";
  } else if (verified) {
    reason = `Matched enrolled voice profile (${Math.round(roundedScore * 100)}% vs ${Math.round(threshold * 100)}% threshold).`;
  } else {
    reason = `Voice similarity (${Math.round(roundedScore * 100)}%) is below your threshold (${Math.round(threshold * 100)}%). Private access remains locked.`;
  }

  return {
    verified,
    score: roundedScore,
    cosineScore: Math.round(cosineScore * 1000) / 1000,
    pitchMatchScore: Math.round(pitchMatchScore * 1000) / 1000,
    threshold,
    reason,
    timestamp,
  };
}

/**
 * Rolling PCM ring buffer attached to a live microphone MediaStream.
 * Lets us verify the exact voice that just spoke "Hey JARVIS" without requiring re-recording.
 */
export class LiveAudioRingBuffer {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private source: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private buffer: Float32Array = new Float32Array(0);
  private writePos = 0;
  private filled = false;
  private sampleRate = 16000;
  private stream: MediaStream | null = null;

  public getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  public getSampleRate(): number {
    return this.sampleRate;
  }

  public isRunning(): boolean {
    return Boolean(this.ctx && this.stream && this.stream.active);
  }

  public async start(existingStream?: MediaStream, maxSeconds = 5): Promise<MediaStream> {
    if (this.isRunning() && this.stream) return this.stream;

    const stream =
      existingStream ||
      (await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      }));

    this.stream = stream;
    this.ctx = createAudioContext();
    if (this.ctx.state === "suspended") {
      await Promise.race([
        this.ctx.resume().catch(() => {}),
        new Promise<void>((resolve) => window.setTimeout(resolve, 400)),
      ]);
    }
    this.sampleRate = this.ctx.sampleRate;
    this.buffer = new Float32Array(Math.floor(this.sampleRate * maxSeconds));
    this.writePos = 0;
    this.filled = false;

    this.source = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0.78;

    this.processor = this.ctx.createScriptProcessor(4096, 1, 1);
    this.silentGain = this.ctx.createGain();
    this.silentGain.gain.value = 0;

    this.processor.onaudioprocess = (event) => {
      const input = event.inputBuffer.getChannelData(0);
      const len = this.buffer.length;
      for (let i = 0; i < input.length; i++) {
        this.buffer[this.writePos++] = input[i];
        if (this.writePos >= len) {
          this.writePos = 0;
          this.filled = true;
        }
      }
    };

    this.source.connect(this.analyser);
    this.analyser.connect(this.processor);
    this.processor.connect(this.silentGain);
    this.silentGain.connect(this.ctx.destination);

    return stream;
  }

  /** Extract the most recent N seconds of live mono PCM samples from the ring buffer */
  public getRecentSamples(seconds = 3.2): Float32Array {
    if (!this.buffer.length) return new Float32Array(0);
    const totalAvailable = this.filled ? this.buffer.length : this.writePos;
    const requested = Math.min(totalAvailable, Math.floor(seconds * this.sampleRate));
    if (requested <= 0) return new Float32Array(0);

    const out = new Float32Array(requested);
    const len = this.buffer.length;
    const startIdx = (this.writePos - requested + len) % len;
    for (let i = 0; i < requested; i++) {
      out[i] = this.buffer[(startIdx + i) % len];
    }
    return out;
  }

  public stop(): void {
    try {
      this.processor?.disconnect();
      this.analyser?.disconnect();
      this.source?.disconnect();
      this.silentGain?.disconnect();
    } catch {
      // ignore disconnect errors
    }
    this.processor = null;
    this.analyser = null;
    this.source = null;
    this.silentGain = null;

    if (this.ctx) {
      this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    if (this.stream) {
      for (const track of this.stream.getTracks()) track.stop();
      this.stream = null;
    }
  }
}
