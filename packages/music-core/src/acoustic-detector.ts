import type {
  AcousticDetectedPitch,
  AcousticMicConfig,
} from '@lucekeys/shared-protocol';

export const DEFAULT_ACOUSTIC_MIC_CONFIG: AcousticMicConfig = {
  referenceA4Hz: 440,
  toleranceCents: 35,
  sensitivity: 0.55,
  refractoryMs: 140,
};

export interface AcousticDetectorOptions extends Partial<AcousticMicConfig> {
  sampleRate: number;
  minMidi?: number;
  maxMidi?: number;
}

export interface AcousticNoteEvent {
  type: 'noteOn' | 'noteOff';
  midi: number;
  velocity: number;
  confidence: number;
  timestampMs: number;
}

export interface AcousticAnalysisResult {
  events: AcousticNoteEvent[];
  inputLevel: number;
  rmsDb: number;
  dominantPitch: AcousticDetectedPitch | null;
  activeNotes: number[];
  analyzedFrame: boolean;
}

interface NoteMeasure {
  score: number;
  weightedEnergy: number;
  powerH1: number;
  snrH1: number;
  snrH2: number;
  snrH3: number;
  bestHarmonicNum: number;
  bestHarmonicPeakBin: number;
  passed: boolean;
  confidence: number;
}

interface NoteTrackState {
  active: boolean;
  confirmFrames: number;
  releaseFrames: number;
  prevEnergy: number;
  peakEnergy: number;
  minRecentEnergy: number;
  lastTriggerMs: number;
}

const WINDOW_SIZE = 2048;
const FFT_SIZE = 4096;
const HALF_FFT = FFT_SIZE / 2;
const HOP_SIZE = 512;

const HARMONICS_HIGH = [1, 2, 3, 4] as const;
const WEIGHTS_HIGH = [1.0, 0.75, 0.5, 0.3] as const;

const HARMONICS_LOW = [1, 2, 3, 4, 5] as const;
const WEIGHTS_LOW = [0.45, 0.9, 0.85, 0.65, 0.4] as const;

export function midiToFrequencyHz(midi: number, referenceA4Hz = 440): number {
  return referenceA4Hz * 2 ** ((midi - 69) / 12);
}

export function frequencyToMidiFloat(freqHz: number, referenceA4Hz = 440): number {
  return 69 + 12 * Math.log2(Math.max(1e-3, freqHz) / referenceA4Hz);
}

export function estimateA4FromDetectedNote(midi: number, measuredFreqHz: number): number {
  const ratio = 2 ** ((midi - 69) / 12);
  const rawA4 = measuredFreqHz / ratio;
  const clamped = Math.max(436, Math.min(446, rawA4));
  return Math.round(clamped * 2) / 2;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/**
 * Détecteur polyphonique score-informed 100 % TypeScript pur (zéro dépendance DOM).
 * Pré-alloue tous les buffers FFT pour éviter toute allocation GC pendant l'exécution temps réel.
 */
export class AcousticNoteDetector {
  private sampleRate: number;
  private decimFactor: 1 | 2;
  private fsEff: number;
  private binHz: number;

  private minMidi: number;
  private maxMidi: number;
  private config: AcousticMicConfig;

  // Biquad passe-bas Butterworth d'ordre 2 avant décimation 2x
  private lpB0 = 1;
  private lpB1 = 0;
  private lpB2 = 0;
  private lpA1 = 0;
  private lpA2 = 0;
  private lpX1 = 0;
  private lpX2 = 0;
  private lpY1 = 0;
  private lpY2 = 0;
  private decimPhase = 0;

  // Buffers DSP pré-alloués
  private readonly hannWindow = new Float32Array(WINDOW_SIZE);
  private readonly ringBuffer = new Float32Array(WINDOW_SIZE);
  private readonly fftRe = new Float32Array(FFT_SIZE);
  private readonly fftIm = new Float32Array(FFT_SIZE);
  private readonly power = new Float32Array(HALF_FFT + 1);
  private readonly bitRev = new Uint16Array(FFT_SIZE);
  private readonly cosTable = new Float32Array(HALF_FFT);
  private readonly sinTable = new Float32Array(HALF_FFT);
  private readonly bgScratch = new Float32Array(32);
  private readonly normScale = 16 / (WINDOW_SIZE * WINDOW_SIZE);

  private ringWriteIdx = 0;
  private filledSamples = 0;
  private samplesSinceHop = 0;

  // Suivi des notes
  private expectedSet = new Set<number>();
  private lookaheadSet = new Set<number>();
  private monitoredSet = new Set<number>();
  private tracks = new Map<number, NoteTrackState>();

  private freeMode = false;
  private tunerActive = false;
  private freeCandidateMidi: number | null = null;
  private freeCandidateFrames = 0;
  private freeActiveMidi: number | null = null;

  private lastDominantPitch: AcousticDetectedPitch | null = null;
  private lastInputLevel = 0;
  private lastRmsDb = -80;

  constructor(options: AcousticDetectorOptions) {
    this.sampleRate = Math.max(8000, options.sampleRate);
    this.minMidi = options.minMidi ?? 21;
    this.maxMidi = options.maxMidi ?? 108;
    this.config = {
      referenceA4Hz: clamp(
        options.referenceA4Hz ?? DEFAULT_ACOUSTIC_MIC_CONFIG.referenceA4Hz,
        436,
        446,
      ),
      toleranceCents: clamp(
        options.toleranceCents ?? DEFAULT_ACOUSTIC_MIC_CONFIG.toleranceCents,
        10,
        65,
      ),
      sensitivity: clamp(
        options.sensitivity ?? DEFAULT_ACOUSTIC_MIC_CONFIG.sensitivity,
        0,
        1,
      ),
      refractoryMs: clamp(
        options.refractoryMs ?? DEFAULT_ACOUSTIC_MIC_CONFIG.refractoryMs,
        50,
        500,
      ),
    };

    this.decimFactor = this.sampleRate > 28000 ? 2 : 1;
    this.fsEff = this.sampleRate / this.decimFactor;
    this.binHz = this.fsEff / FFT_SIZE;

    this.initFftTables();
    this.initLowPassFilter();
  }

  private initFftTables(): void {
    for (let i = 0; i < WINDOW_SIZE; i++) {
      this.hannWindow[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (WINDOW_SIZE - 1)));
    }

    const bits = Math.round(Math.log2(FFT_SIZE));
    for (let i = 0; i < FFT_SIZE; i++) {
      let rev = 0;
      let x = i;
      for (let b = 0; b < bits; b++) {
        rev = (rev << 1) | (x & 1);
        x >>= 1;
      }
      this.bitRev[i] = rev;
    }

    for (let k = 0; k < HALF_FFT; k++) {
      const angle = (-2 * Math.PI * k) / FFT_SIZE;
      this.cosTable[k] = Math.cos(angle);
      this.sinTable[k] = Math.sin(angle);
    }
  }

  private initLowPassFilter(): void {
    // Butterworth 2e ordre à fc = 0.40 * fsEff (évite le repliement lors de la décimation 2x)
    const fc = 0.4 * this.fsEff;
    const omega = (2 * Math.PI * fc) / this.sampleRate;
    const sinW = Math.sin(omega);
    const cosW = Math.cos(omega);
    const alpha = sinW / (2 * Math.SQRT1_2);
    const a0 = 1 + alpha;

    this.lpB0 = (1 - cosW) / 2 / a0;
    this.lpB1 = (1 - cosW) / a0;
    this.lpB2 = (1 - cosW) / 2 / a0;
    this.lpA1 = (-2 * cosW) / a0;
    this.lpA2 = (1 - alpha) / a0;
  }

  public updateOptions(
    patch: Partial<AcousticMicConfig> & { minMidi?: number; maxMidi?: number },
  ): void {
    if (patch.referenceA4Hz !== undefined) {
      this.config.referenceA4Hz = clamp(patch.referenceA4Hz, 436, 446);
    }
    if (patch.toleranceCents !== undefined) {
      this.config.toleranceCents = clamp(patch.toleranceCents, 10, 65);
    }
    if (patch.sensitivity !== undefined) {
      this.config.sensitivity = clamp(patch.sensitivity, 0, 1);
    }
    if (patch.refractoryMs !== undefined) {
      this.config.refractoryMs = clamp(patch.refractoryMs, 50, 500);
    }
    if (patch.minMidi !== undefined) {
      this.minMidi = patch.minMidi;
    }
    if (patch.maxMidi !== undefined) {
      this.maxMidi = patch.maxMidi;
    }
  }

  public setExpectedNotes(expected: readonly number[], lookahead: readonly number[] = []): void {
    this.expectedSet.clear();
    for (const m of expected) {
      if (m >= this.minMidi && m <= this.maxMidi) {
        this.expectedSet.add(m);
      }
    }
    this.lookaheadSet.clear();
    for (const m of lookahead) {
      if (m >= this.minMidi && m <= this.maxMidi && !this.expectedSet.has(m)) {
        this.lookaheadSet.add(m);
      }
    }
  }

  public setFreeMode(enabled: boolean): void {
    if (this.freeMode !== enabled) {
      this.freeMode = enabled;
      this.freeCandidateMidi = null;
      this.freeCandidateFrames = 0;
      this.freeActiveMidi = null;
    }
  }

  public setTunerActive(active: boolean): void {
    this.tunerActive = active;
    if (!active) {
      this.lastDominantPitch = null;
    }
  }

  public reset(): void {
    this.ringBuffer.fill(0);
    this.ringWriteIdx = 0;
    this.filledSamples = 0;
    this.samplesSinceHop = 0;
    this.lpX1 = 0;
    this.lpX2 = 0;
    this.lpY1 = 0;
    this.lpY2 = 0;
    this.decimPhase = 0;
    this.tracks.clear();
    this.freeCandidateMidi = null;
    this.freeCandidateFrames = 0;
    this.freeActiveMidi = null;
    this.lastDominantPitch = null;
    this.lastInputLevel = 0;
    this.lastRmsDb = -80;
  }

  public getActiveNotes(): number[] {
    const out: number[] = [];
    for (const [midi, track] of this.tracks) {
      if (track.active) {
        out.push(midi);
      }
    }
    return out;
  }

  public processBlock(samples: Float32Array, timestampMs: number): AcousticAnalysisResult {
    const len = samples.length;
    if (len === 0) {
      return {
        events: [],
        inputLevel: this.lastInputLevel,
        rmsDb: this.lastRmsDb,
        dominantPitch: this.lastDominantPitch,
        activeNotes: this.getActiveNotes(),
        analyzedFrame: false,
      };
    }

    let sumSq = 0;
    for (let i = 0; i < len; i++) {
      const s = samples[i] ?? 0;
      sumSq += s * s;

      if (this.decimFactor === 2) {
        const y =
          this.lpB0 * s +
          this.lpB1 * this.lpX1 +
          this.lpB2 * this.lpX2 -
          this.lpA1 * this.lpY1 -
          this.lpA2 * this.lpY2;
        this.lpX2 = this.lpX1;
        this.lpX1 = s;
        this.lpY2 = this.lpY1;
        this.lpY1 = y;

        this.decimPhase = (this.decimPhase + 1) & 1;
        if (this.decimPhase === 0) {
          this.pushDecimatedSample(y);
        }
      } else {
        this.pushDecimatedSample(s);
      }
    }

    const rms = Math.sqrt(sumSq / len);
    const rmsDb = rms > 1e-6 ? 20 * Math.log10(rms) : -80;
    const inputLevel = clamp((rmsDb + 60) / 54, 0, 1);
    this.lastRmsDb = rmsDb;
    this.lastInputLevel = inputLevel;

    const events: AcousticNoteEvent[] = [];
    let analyzedFrame = false;

    while (this.samplesSinceHop >= HOP_SIZE && this.filledSamples >= WINDOW_SIZE) {
      this.samplesSinceHop -= HOP_SIZE;
      analyzedFrame = true;
      this.computePowerSpectrum();
      this.analyzeFrame(timestampMs, events);
    }

    return {
      events,
      inputLevel,
      rmsDb,
      dominantPitch: this.lastDominantPitch,
      activeNotes: this.getActiveNotes(),
      analyzedFrame,
    };
  }

  private pushDecimatedSample(sample: number): void {
    this.ringBuffer[this.ringWriteIdx] = sample;
    this.ringWriteIdx = (this.ringWriteIdx + 1) % WINDOW_SIZE;
    if (this.filledSamples < WINDOW_SIZE) {
      this.filledSamples++;
    }
    this.samplesSinceHop++;
  }

  private computePowerSpectrum(): void {
    this.fftRe.fill(0);
    this.fftIm.fill(0);

    // Les indices i >= WINDOW_SIZE (zero-padding) restent à 0 dans fftRe.
    for (let i = 0; i < WINDOW_SIZE; i++) {
      const idx = (this.ringWriteIdx + i) % WINDOW_SIZE;
      const windowed = (this.ringBuffer[idx] ?? 0) * (this.hannWindow[i] ?? 0);
      const rev = this.bitRev[i] ?? 0;
      this.fftRe[rev] = windowed;
    }

    // FFT Cooley-Tukey radix-2 itérative en place
    for (let size = 2; size <= FFT_SIZE; size <<= 1) {
      const halfSize = size >> 1;
      const tableStep = FFT_SIZE / size;
      for (let i = 0; i < FFT_SIZE; i += size) {
        for (let j = 0; j < halfSize; j++) {
          const twIdx = j * tableStep;
          const cos = this.cosTable[twIdx] ?? 1;
          const sin = this.sinTable[twIdx] ?? 0;
          const evenIdx = i + j;
          const oddIdx = evenIdx + halfSize;
          const oddRe = this.fftRe[oddIdx] ?? 0;
          const oddIm = this.fftIm[oddIdx] ?? 0;
          const tRe = oddRe * cos - oddIm * sin;
          const tIm = oddRe * sin + oddIm * cos;
          const evenRe = this.fftRe[evenIdx] ?? 0;
          const evenIm = this.fftIm[evenIdx] ?? 0;
          this.fftRe[oddIdx] = evenRe - tRe;
          this.fftIm[oddIdx] = evenIm - tIm;
          this.fftRe[evenIdx] = evenRe + tRe;
          this.fftIm[evenIdx] = evenIm + tIm;
        }
      }
    }

    for (let k = 0; k <= HALF_FFT; k++) {
      const re = this.fftRe[k] ?? 0;
      const im = this.fftIm[k] ?? 0;
      this.power[k] = (re * re + im * im) * this.normScale;
    }
  }

  private measureLocalBackground(centerBin: number): number {
    let count = 0;
    const minBin = 2;
    const maxBin = HALF_FFT - 2;

    const leftStart = Math.max(minBin, centerBin - 14);
    const leftEnd = Math.min(maxBin, centerBin - 4);
    for (let k = leftStart; k <= leftEnd; k++) {
      this.bgScratch[count++] = this.power[k] ?? 0;
    }

    const rightStart = Math.max(minBin, centerBin + 4);
    const rightEnd = Math.min(maxBin, centerBin + 14);
    for (let k = rightStart; k <= rightEnd; k++) {
      this.bgScratch[count++] = this.power[k] ?? 0;
    }

    if (count === 0) return 0;

    // Tri par insertion en place (au plus 22 valeurs)
    for (let i = 1; i < count; i++) {
      const key = this.bgScratch[i] ?? 0;
      let j = i - 1;
      while (j >= 0 && (this.bgScratch[j] ?? 0) > key) {
        this.bgScratch[j + 1] = this.bgScratch[j] ?? 0;
        j--;
      }
      this.bgScratch[j + 1] = key;
    }

    return this.bgScratch[Math.floor(count * 0.25)] ?? 0;
  }

  private probeFrequencyPeak(
    targetHz: number,
    centsLow: number,
    centsHigh: number,
    absPowerFloor: number,
  ): { peakPower: number; peakBin: number; snr: number } {
    if (targetHz < 55 || targetHz > Math.min(7500, 0.42 * this.fsEff)) {
      return { peakPower: 0, peakBin: 0, snr: 0 };
    }
    const lowHz = targetHz * 2 ** (-centsLow / 1200);
    const highHz = targetHz * 2 ** (centsHigh / 1200);
    const lowBin = Math.max(2, Math.floor(lowHz / this.binHz));
    const highBin = Math.min(HALF_FFT - 2, Math.ceil(highHz / this.binHz));
    if (highBin < lowBin) {
      return { peakPower: 0, peakBin: 0, snr: 0 };
    }

    let peakPower = 0;
    let peakBin = lowBin;
    for (let k = lowBin; k <= highBin; k++) {
      const p = this.power[k] ?? 0;
      if (p > peakPower) {
        peakPower = p;
        peakBin = k;
      }
    }

    const bg = this.measureLocalBackground(peakBin);
    const snr = peakPower / (bg + absPowerFloor * 0.15);
    return { peakPower, peakBin, snr };
  }

  private measureNote(midi: number, activeExpectedSet: ReadonlySet<number>): NoteMeasure {
    const f0 = midiToFrequencyHz(midi, this.config.referenceA4Hz);
    const tol = this.config.toleranceCents;

    const minRmsDb = -36 - this.config.sensitivity * 26;
    const absPowerFloor = 10 ** (minRmsDb / 10);
    const snrSingleMin = 5.5 - this.config.sensitivity * 2.5;
    const scoreMin = 2.2 - this.config.sensitivity * 0.7;
    const notePowerMin = absPowerFloor * 0.6;

    const harmonics = midi < 48 ? HARMONICS_LOW : HARMONICS_HIGH;
    const weights = midi < 48 ? WEIGHTS_LOW : WEIGHTS_HIGH;

    let score = 0;
    let weightedEnergy = 0;
    let strongHarmonicCount = 0;

    let powerH1 = 0;
    let snrH1 = 0;
    let binH1 = 0;
    let snrH2 = 0;
    let binH2 = 0;
    let powerH3 = 0;
    let snrH3 = 0;
    let binH3 = 0;
    let snrH5 = 0;
    let powerH5 = 0;

    for (let i = 0; i < harmonics.length; i++) {
      const h = harmonics[i]!;
      const w = weights[i]!;
      const fh = f0 * h;
      const probe = this.probeFrequencyPeak(fh, tol, tol + h * 3, absPowerFloor);
      if (probe.peakBin === 0) continue;

      weightedEnergy += w * probe.peakPower;
      const contrib = w * Math.min(2.5, Math.sqrt(Math.max(0, probe.snr / snrSingleMin)));
      score += contrib;

      if (probe.snr >= snrSingleMin && probe.peakPower >= absPowerFloor * 0.12) {
        strongHarmonicCount++;
      }

      if (h === 1) {
        powerH1 = probe.peakPower;
        snrH1 = probe.snr;
        binH1 = probe.peakBin;
      } else if (h === 2) {
        snrH2 = probe.snr;
        binH2 = probe.peakBin;
      } else if (h === 3) {
        powerH3 = probe.peakPower;
        snrH3 = probe.snr;
        binH3 = probe.peakBin;
      } else if (h === 5) {
        powerH5 = probe.peakPower;
        snrH5 = probe.snr;
      }
    }

    // 1. Confirmation harmoniques impaires (bloque l'octave supérieure jouée par erreur)
    const oddConfirmed =
      (snrH1 >= snrSingleMin && powerH1 >= absPowerFloor * 0.12) ||
      (snrH3 >= snrSingleMin * 1.1 && powerH3 >= absPowerFloor * 0.12) ||
      (midi < 48 && snrH5 >= snrSingleMin * 1.1 && powerH5 >= absPowerFloor * 0.12);

    const highPitchConfirmed =
      midi < 52 ||
      snrH1 >= snrSingleMin * 0.65 ||
      (snrH2 >= snrSingleMin * 1.4 && snrH3 >= snrSingleMin * 1.2);

    // 2. Confirmation multi-harmonique (bloque sifflements/claps/quintes)
    const multiHarmonicConfirmed =
      midi <= 84 ? strongHarmonicCount >= 2 || snrH1 >= snrSingleMin * 3.0 : snrH1 >= snrSingleMin * 1.3;

    let passed =
      oddConfirmed &&
      highPitchConfirmed &&
      multiHarmonicConfirmed &&
      score >= scoreMin &&
      weightedEnergy >= notePowerMin;

    // 3. Rejet sous-octave (bloque m - 12 quand non attendue)
    // Attention : si m + 7 (quinte, ex: Sol3 dans [Do3, Sol3, Do4]) est dans l'accord attendu,
    // f0 * 1.5 correspond à la fondamentale de m + 7 et ne doit pas faire rejeter m !
    if (passed && midi - 12 >= 21 && !activeExpectedSet.has(midi - 12)) {
      const sub1 = this.probeFrequencyPeak(f0 * 0.5, tol, tol + 4, absPowerFloor);
      const sub3 = this.probeFrequencyPeak(f0 * 1.5, tol, tol + 9, absPowerFloor);
      const fifthExpected = activeExpectedSet.has(midi + 7);
      const sub1Freq =
        sub1.peakBin > 0 ? this.refineFrequencyParabolic(sub1.peakBin, 1) : 0;
      const sub1CentsErr =
        sub1Freq > 0 ? Math.abs(1200 * Math.log2(sub1Freq / (f0 * 0.5))) : 999;
      const sub1Valid =
        sub1CentsErr <= tol &&
        (midi - 12 >= 48 ? sub1.snr >= snrSingleMin * 1.1 : sub1.snr >= snrSingleMin * 0.6);
      const sub3InRange = f0 * 1.5 <= Math.min(7500, 0.42 * this.fsEff);
      const sub3Valid = fifthExpected || !sub3InRange || sub3.snr >= snrSingleMin * 0.8;
      if (
        sub1Valid &&
        sub3Valid &&
        sub1.peakPower + (fifthExpected ? 0 : sub3.peakPower) > powerH1 * 0.7
      ) {
        passed = false;
      }
    }

    // 4. Rejet 12e inférieure (bloque m - 19 quand non attendue)
    // Attention : (2/3) * f0 correspond à m - 7 (quinte inférieure) si elle est attendue.
    if (passed && midi - 19 >= 21 && !activeExpectedSet.has(midi - 19)) {
      const sub12th1 = this.probeFrequencyPeak(f0 / 3, tol, tol + 4, absPowerFloor);
      const sub12th2 = this.probeFrequencyPeak((2 * f0) / 3, tol, tol + 6, absPowerFloor);
      const lowerFifthExpected = activeExpectedSet.has(midi - 7);
      const sub12th1Freq =
        sub12th1.peakBin > 0 ? this.refineFrequencyParabolic(sub12th1.peakBin, 1) : 0;
      const sub12th1CentsErr =
        sub12th1Freq > 0 ? Math.abs(1200 * Math.log2(sub12th1Freq / (f0 / 3))) : 999;
      if (
        !lowerFifthExpected &&
        sub12th1CentsErr <= tol &&
        sub12th2.snr >= snrSingleMin * 1.2 &&
        sub12th1.snr >= snrSingleMin * 0.6 &&
        sub12th1.peakPower + sub12th2.peakPower > powerH1 * 1.2
      ) {
        passed = false;
      }
    }

    let bestHarmonicNum = 1;
    let bestHarmonicPeakBin = binH1;
    if (midi >= 48 && binH1 > 0 && snrH1 >= snrSingleMin * 1.2) {
      bestHarmonicNum = 1;
      bestHarmonicPeakBin = binH1;
    } else if (midi < 48 && snrH2 > snrH1 && binH2 > 0) {
      bestHarmonicNum = 2;
      bestHarmonicPeakBin = binH2;
    } else if (binH1 === 0 && binH2 > 0) {
      bestHarmonicNum = 2;
      bestHarmonicPeakBin = binH2;
    } else if (binH1 === 0 && binH3 > 0) {
      bestHarmonicNum = 3;
      bestHarmonicPeakBin = binH3;
    }

    const confidence = clamp((score - scoreMin * 0.5) / (scoreMin * 2), 0, 1);

    return {
      score,
      weightedEnergy,
      powerH1,
      snrH1,
      snrH2,
      snrH3,
      bestHarmonicNum,
      bestHarmonicPeakBin,
      passed,
      confidence,
    };
  }

  private getOrCreateTrack(midi: number): NoteTrackState {
    let t = this.tracks.get(midi);
    if (!t) {
      t = {
        active: false,
        confirmFrames: 0,
        releaseFrames: 0,
        prevEnergy: 0,
        peakEnergy: 0,
        minRecentEnergy: 0,
        lastTriggerMs: -10000,
      };
      this.tracks.set(midi, t);
    }
    return t;
  }

  private energyToVelocity(weightedEnergy: number): number {
    const db = 10 * Math.log10(Math.max(1e-8, weightedEnergy));
    const norm = clamp((db + 50) / 36, 0.15, 1);
    return Math.round(35 + norm * 92);
  }

  private analyzeFrame(timestampMs: number, events: AcousticNoteEvent[]): void {
    const minRmsDb = -36 - this.config.sensitivity * 26;
    const absPowerFloor = 10 ** (minRmsDb / 10);
    const scoreMin = 2.2 - this.config.sensitivity * 0.7;
    const notePowerMin = absPowerFloor * 0.6;

    // 1. Notes surveillées (expected U lookahead U actives)
    this.monitoredSet.clear();
    for (const m of this.expectedSet) this.monitoredSet.add(m);
    for (const m of this.lookaheadSet) this.monitoredSet.add(m);
    for (const [m, track] of this.tracks) {
      if (track.active) this.monitoredSet.add(m);
    }

    for (const midi of this.monitoredSet) {
      const measure = this.measureNote(midi, this.expectedSet);
      const track = this.getOrCreateTrack(midi);
      const isExpected = this.expectedSet.has(midi);

      if (!track.active) {
        if (measure.passed && isExpected) {
          track.confirmFrames++;
          if (
            track.confirmFrames >= 2 &&
            timestampMs - track.lastTriggerMs >= this.config.refractoryMs
          ) {
            track.active = true;
            track.confirmFrames = 0;
            track.releaseFrames = 0;
            track.peakEnergy = measure.weightedEnergy;
            track.minRecentEnergy = measure.weightedEnergy;
            track.lastTriggerMs = timestampMs;
            events.push({
              type: 'noteOn',
              midi,
              velocity: this.energyToVelocity(measure.weightedEnergy),
              confidence: measure.confidence,
              timestampMs,
            });
          }
        } else {
          track.confirmFrames = 0;
        }
      } else {
        track.peakEnergy = Math.max(track.peakEnergy, measure.weightedEnergy);
        track.minRecentEnergy = Math.min(
          track.minRecentEnergy * 1.03,
          measure.weightedEnergy,
        );

        const shouldRelease =
          (!measure.passed && measure.score < scoreMin * 0.65) ||
          measure.weightedEnergy < notePowerMin * 0.45;

        if (shouldRelease) {
          track.releaseFrames++;
          if (track.releaseFrames >= 2) {
            track.active = false;
            track.releaseFrames = 0;
            track.confirmFrames = 0;
            events.push({
              type: 'noteOff',
              midi,
              velocity: 0,
              confidence: measure.confidence,
              timestampMs,
            });
          }
        } else {
          track.releaseFrames = 0;
          // Ré-attaque sur note répétée (ex: Do4 -> Do4 -> Do4 avec résonance continue)
          if (
            isExpected &&
            measure.passed &&
            timestampMs - track.lastTriggerMs >= this.config.refractoryMs &&
            measure.weightedEnergy > track.minRecentEnergy * 2.1 &&
            measure.weightedEnergy > track.prevEnergy * 1.3
          ) {
            track.lastTriggerMs = timestampMs;
            track.peakEnergy = measure.weightedEnergy;
            track.minRecentEnergy = measure.weightedEnergy;
            events.push({
              type: 'noteOff',
              midi,
              velocity: 0,
              confidence: measure.confidence,
              timestampMs,
            });
            events.push({
              type: 'noteOn',
              midi,
              velocity: this.energyToVelocity(measure.weightedEnergy),
              confidence: measure.confidence,
              timestampMs,
            });
          }
        }
      }

      track.prevEnergy = measure.weightedEnergy;
    }

    // Nettoyage des pistes inactives qui ne sont plus surveillées
    for (const [midi, track] of this.tracks) {
      if (!track.active && !this.expectedSet.has(midi) && !this.lookaheadSet.has(midi)) {
        if (track.confirmFrames === 0) {
          this.tracks.delete(midi);
        }
      }
    }

    // 2. Accordeur / Test & Mode Libre monophonique
    if (this.tunerActive || this.freeMode) {
      this.detectDominantPitch(timestampMs, events);
    } else {
      this.lastDominantPitch = null;
    }
  }

  private refineFrequencyParabolic(peakBin: number, harmonicNum: number): number {
    if (peakBin <= 1 || peakBin >= HALF_FFT - 1) {
      return (peakBin * this.binHz) / harmonicNum;
    }
    const pLeft = Math.log(Math.max(1e-12, this.power[peakBin - 1] ?? 1e-12));
    const pMid = Math.log(Math.max(1e-12, this.power[peakBin] ?? 1e-12));
    const pRight = Math.log(Math.max(1e-12, this.power[peakBin + 1] ?? 1e-12));
    const denom = pLeft - 2 * pMid + pRight;
    const delta = Math.abs(denom) > 1e-9 ? clamp((0.5 * (pLeft - pRight)) / denom, -0.5, 0.5) : 0;
    return ((peakBin + delta) * this.binHz) / harmonicNum;
  }

  private detectDominantPitch(timestampMs: number, events: AcousticNoteEvent[]): void {
    const minRmsDb = -36 - this.config.sensitivity * 26;
    const absPowerFloor = 10 ** (minRmsDb / 10);
    const notePowerMin = absPowerFloor * 0.6;
    const emptySet = EMPTY_SET;
    let bestMidi: number | null = null;
    let bestMeasure: NoteMeasure | null = null;

    for (let midi = this.minMidi; midi <= this.maxMidi; midi++) {
      const m = this.measureNote(midi, emptySet);
      if (m.passed && (!bestMeasure || m.score > bestMeasure.score)) {
        bestMidi = midi;
        bestMeasure = m;
      }
    }

    if (
      bestMidi !== null &&
      bestMeasure &&
      bestMeasure.bestHarmonicPeakBin > 0 &&
      bestMeasure.weightedEnergy >= notePowerMin * 3
    ) {
      const freqHz = this.refineFrequencyParabolic(
        bestMeasure.bestHarmonicPeakBin,
        bestMeasure.bestHarmonicNum,
      );
      const expectedHz = midiToFrequencyHz(bestMidi, this.config.referenceA4Hz);
      const centsOffset = Math.round(1200 * Math.log2(Math.max(1e-3, freqHz) / expectedHz));
      this.lastDominantPitch = {
        midi: bestMidi,
        frequencyHz: freqHz,
        centsOffset,
        confidence: bestMeasure.confidence,
      };
    } else {
      this.lastDominantPitch = null;
    }

    if (!this.freeMode) return;

    if (bestMidi !== null && bestMeasure) {
      if (this.freeCandidateMidi === bestMidi) {
        this.freeCandidateFrames++;
      } else {
        this.freeCandidateMidi = bestMidi;
        this.freeCandidateFrames = 1;
      }

      if (this.freeCandidateFrames >= 2 && this.freeActiveMidi !== bestMidi) {
        if (this.freeActiveMidi !== null) {
          events.push({
            type: 'noteOff',
            midi: this.freeActiveMidi,
            velocity: 0,
            confidence: bestMeasure.confidence,
            timestampMs,
          });
        }
        this.freeActiveMidi = bestMidi;
        events.push({
          type: 'noteOn',
          midi: bestMidi,
          velocity: this.energyToVelocity(bestMeasure.weightedEnergy),
          confidence: bestMeasure.confidence,
          timestampMs,
        });
      }
    } else {
      this.freeCandidateMidi = null;
      this.freeCandidateFrames = 0;
      if (this.freeActiveMidi !== null) {
        events.push({
          type: 'noteOff',
          midi: this.freeActiveMidi,
          velocity: 0,
          confidence: 0,
          timestampMs,
        });
        this.freeActiveMidi = null;
      }
    }
  }
}

const EMPTY_SET: ReadonlySet<number> = new Set<number>();
