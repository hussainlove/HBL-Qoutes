import { TransitionStyle } from '../types/studio';

export type BookSoundKind = 'open' | 'flip' | 'close';

export interface BookSoundEvent {
  time: number;
  kind: BookSoundKind;
}

const SOUND_CACHE = new Map<string, AudioBuffer>();

function pseudoRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s & 0xffffff) / 0x1000000;
  };
}

/**
 * Generates ultra-calm, whisper-soft, warm silk-paper acoustic PCM samples (mono Float32)
 * for gentle book opening, soothing page turns, and quiet closing without harsh noise.
 */
export function synthesizeBookSoundSamples(
  kind: BookSoundKind,
  sampleRate = 24000,
  transitionStyle: TransitionStyle = 'page-flip'
): Float32Array {
  const duration = kind === 'open' ? 0.56 : kind === 'close' ? 0.52 : 0.44;
  const len = Math.floor(duration * sampleRate);
  const out = new Float32Array(len);
  const rand = pseudoRand(
    kind === 'open' ? 4019 : kind === 'close' ? 7919 : 2029 + transitionStyle.length * 37
  );

  let lp1 = 0;
  let lp2 = 0;
  let b0 = 0;
  let b1 = 0;
  let b2 = 0;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const u = t / duration;
    const white = rand() * 2 - 1;

    // Deeply smoothed warm pink-brown noise (zero sharp hiss)
    b0 = 0.996 * b0 + white * 0.025;
    b1 = 0.98 * b1 + white * 0.055;
    b2 = 0.94 * b2 + white * 0.09;
    const warmNoise = b0 + b1 + b2;

    // Smooth bell envelope so sound breathes in and out gently
    const bell = Math.sin(Math.PI * Math.min(1, Math.max(0, u))) ** 2;

    // Double low-pass smoothing keeps tone velvety, low, and soothing
    const centerFreq =
      kind === 'flip'
        ? 290 + 180 * Math.sin(u * Math.PI)
        : kind === 'open'
        ? 240 + 150 * Math.sin(u * Math.PI)
        : 260 - 110 * u;
    const f = Math.min(0.18, (2 * Math.PI * centerFreq) / sampleRate);
    lp1 += f * (warmNoise - lp1);
    lp2 += f * (lp1 - lp2);

    let sample = 0;
    if (kind === 'flip') {
      // Soft breath-like paper brush only
      sample = lp2 * bell * 0.72;
    } else if (kind === 'open') {
      // Gentle silk lift with a whisper-low warm undertone
      const softPad = Math.sin(2 * Math.PI * 64 * t) * bell * 0.045;
      sample = lp2 * bell * 0.62 + softPad;
    } else {
      // Soft settling breeze with tiny muffled cushion thud
      const softSettle =
        t >= 0.28
          ? Math.sin(2 * Math.PI * 56 * (t - 0.28)) *
            Math.exp(-(t - 0.28) * 14) *
            0.055
          : 0;
      sample = lp2 * bell * 0.56 + softSettle;
    }

    // Long silky fade-in and fade-out to eliminate any click or startle
    const edgeFade =
      Math.min(1, i / (sampleRate * 0.045)) *
      Math.min(1, (len - 1 - i) / (sampleRate * 0.075));
    out[i] = Math.max(-0.35, Math.min(0.35, sample * edgeFade * 0.24));
  }

  return out;
}

export function playBookSound(
  ctx: AudioContext,
  kind: BookSoundKind,
  transitionStyle: TransitionStyle = 'page-flip'
): void {
  try {
    const key = `${kind}:${transitionStyle}:${ctx.sampleRate}`;
    let buffer = SOUND_CACHE.get(key);
    if (!buffer) {
      const samples = synthesizeBookSoundSamples(
        kind,
        ctx.sampleRate,
        transitionStyle
      );
      buffer = ctx.createBuffer(1, samples.length, ctx.sampleRate);
      buffer.getChannelData(0).set(samples);
      SOUND_CACHE.set(key, buffer);
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const gain = ctx.createGain();
    // Whisper-quiet, calm background volume (never competes with voiceover)
    gain.gain.value = 0.26;
    src.connect(gain);
    gain.connect(ctx.destination);
    src.start(0);
  } catch {
    // Ignore preview audio errors cleanly
  }
}
