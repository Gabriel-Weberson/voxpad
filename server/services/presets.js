import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_PRESETS_DIR = path.resolve(__dirname, '../../data/presets');
export const PRESETS_DIR = DEFAULT_PRESETS_DIR;

const SAMPLE_RATE = 48000;

/**
 * Encodes stereo Float32Arrays [-1, 1] into a 48kHz 16-bit PCM WAV Buffer.
 */
function encodeStereoWav(left, right, sampleRate = SAMPLE_RATE) {
  const numFrames = Math.min(left.length, right.length);
  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * blockAlign, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    buffer.writeInt16LE(l < 0 ? Math.round(l * 32768) : Math.round(l * 32767), offset);
    buffer.writeInt16LE(r < 0 ? Math.round(r * 32768) : Math.round(r * 32767), offset + 2);
    offset += 4;
  }

  return buffer;
}

/**
 * Synthesizes a single realistic wooden door knock impulse into a mono buffer.
 */
function createWoodKnock(durationSec = 0.19, intensity = 1.0, muffled = false) {
  const len = Math.floor(durationSec * SAMPLE_RATE);
  const out = new Float32Array(len);
  let seed = Math.floor(intensity * 9973) + 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 1073741823.5) - 1;
  };

  let lpState = 0;
  const lpAlpha = muffled ? 0.16 : 0.34;
  const baseFreq = muffled ? 128 : 158;

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;

    // Knuckle impact transient (filtered noise burst)
    const impactEnv = Math.exp(-t * (muffled ? 150 : 210));
    const noise = rand() * impactEnv * (muffled ? 0.45 : 0.72);
    lpState += lpAlpha * (noise - lpState);

    // Hollow wooden door panel resonant modes
    const body1 = Math.sin(2 * Math.PI * baseFreq * t + 0.3 * Math.sin(2 * Math.PI * 52 * t)) * Math.exp(-t * 38);
    const body2 = Math.sin(2 * Math.PI * (baseFreq * 1.92) * t) * Math.exp(-t * 58) * 0.55;
    const body3 = Math.sin(2 * Math.PI * (baseFreq * 3.15) * t) * Math.exp(-t * 95) * (muffled ? 0.14 : 0.28);
    const subThump = Math.sin(2 * Math.PI * 78 * t) * Math.exp(-t * 30) * 0.42;

    // Crisp attack ramp (0.8ms) to avoid digital click
    const attack = Math.min(1, t / 0.0008);
    out[i] = (lpState * 0.85 + body1 * 0.52 + body2 * 0.38 + body3 * 0.25 + subThump * 0.32) * attack * intensity;
  }

  return out;
}

/**
 * Adds a mono clip at a given start time with realistic binaural ITD + subtle room reflection.
 * pan: -1 (hard left) to +1 (hard right)
 */
function mixBinaural(left, right, clip, startSec, pan = 0, gain = 1.0) {
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  // Interaural Time Difference (~0.62ms max across head)
  const itdSamples = Math.round(Math.abs(pan) * 0.00062 * SAMPLE_RATE);
  const leftDelay = pan > 0 ? itdSamples : 0;
  const rightDelay = pan < 0 ? itdSamples : 0;

  // Strong ear separation with tiny natural crossfeed (head shadow)
  const lGain = (pan <= 0 ? 1.0 : Math.max(0.035, 1.0 - pan * 0.965)) * gain;
  const rGain = (pan >= 0 ? 1.0 : Math.max(0.035, 1.0 + pan * 0.965)) * gain;

  for (let i = 0; i < clip.length; i++) {
    const li = startIdx + i + leftDelay;
    const ri = startIdx + i + rightDelay;
    if (li >= 0 && li < left.length) left[li] += clip[i] * lGain;
    if (ri >= 0 && ri < right.length) right[ri] += clip[i] * rGain;

    // Subtle bedroom wall early reflection (14ms & 26ms)
    const ref1 = startIdx + i + Math.floor(0.014 * SAMPLE_RATE);
    const ref2 = startIdx + i + Math.floor(0.026 * SAMPLE_RATE);
    if (ref1 < left.length) {
      left[ref1] += clip[i] * rGain * 0.07;
      right[ref1] += clip[i] * lGain * 0.07;
    }
    if (ref2 < left.length) {
      left[ref2] += clip[i] * lGain * 0.04;
      right[ref2] += clip[i] * rGain * 0.04;
    }
  }
}

function generateTocToc8D() {
  const totalSec = 2.9;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  // Left ear: 3 realistic knocks
  mixBinaural(left, right, createWoodKnock(0.19, 0.96, false), 0.12, -1.0, 0.95);
  mixBinaural(left, right, createWoodKnock(0.19, 0.84, false), 0.36, -1.0, 0.92);
  mixBinaural(left, right, createWoodKnock(0.21, 1.00, false), 0.59, -1.0, 0.98);

  // Right ear: 3 realistic knocks after dramatic pause
  mixBinaural(left, right, createWoodKnock(0.19, 0.94, false), 1.48, 1.0, 0.95);
  mixBinaural(left, right, createWoodKnock(0.19, 0.86, false), 1.72, 1.0, 0.92);
  mixBinaural(left, right, createWoodKnock(0.22, 1.00, false), 1.96, 1.0, 0.98);

  return encodeStereoWav(left, right);
}

function generateTocTocDoorMonoFriendly() {
  const totalSec = 1.6;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  // Slightly muffled wooden bedroom door knocks — convincing even in mono VoIP voice chats
  mixBinaural(left, right, createWoodKnock(0.22, 0.92, true), 0.10, -0.2, 0.95);
  mixBinaural(left, right, createWoodKnock(0.22, 0.78, true), 0.35, -0.15, 0.88);
  mixBinaural(left, right, createWoodKnock(0.25, 0.98, true), 0.61, -0.2, 0.96);

  return encodeStereoWav(left, right);
}

function generateFakePing() {
  const totalSec = 0.65;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  const notes = [
    { start: 0.02, freq: 880, dur: 0.18 },
    { start: 0.13, freq: 1174.66, dur: 0.38 }
  ];

  for (const n of notes) {
    const startIdx = Math.floor(n.start * SAMPLE_RATE);
    const nLen = Math.floor(n.dur * SAMPLE_RATE);
    for (let i = 0; i < nLen && startIdx + i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1, t / 0.004) * Math.exp(-t * 10.5);
      const val = (Math.sin(2 * Math.PI * n.freq * t) * 0.68 +
                   Math.sin(2 * Math.PI * n.freq * 2 * t) * 0.16) * env * 0.75;
      left[startIdx + i] += val;
      right[startIdx + i] += val;
    }
  }

  return encodeStereoWav(left, right);
}

function generateSuspense8D() {
  const totalSec = 4.2;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  for (let i = 0; i < len; i++) {
    const t = i / SAMPLE_RATE;
    const progress = t / totalSec;
    const env = Math.min(1, t / 0.4) * Math.min(1, (totalSec - t) / 0.55);
    const freq = 95 + progress * 190;
    const shimmer = Math.sin(2 * Math.PI * (freq * 3.01) * t) * 0.18 * progress;
    const base = Math.sin(2 * Math.PI * freq * t) * 0.45 + Math.sin(2 * Math.PI * (freq * 1.5) * t) * 0.25 + shimmer;

    // Continuous 360-degree 8D panning orbit
    const angle = 2 * Math.PI * 0.75 * t;
    const pan = Math.sin(angle);
    const lGain = Math.sqrt(0.5 * (1 - pan));
    const rGain = Math.sqrt(0.5 * (1 + pan));

    left[i] = base * env * lGain * 0.75;
    right[i] = base * env * rGain * 0.75;
  }

  return encodeStereoWav(left, right);
}

function generateAirhorn() {
  const totalSec = 1.65;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  const hits = [
    { start: 0.02, dur: 0.16 },
    { start: 0.22, dur: 0.16 },
    { start: 0.44, dur: 1.05 }
  ];
  const freqs = [392.0, 493.88, 587.33, 783.99];

  for (const h of hits) {
    const startIdx = Math.floor(h.start * SAMPLE_RATE);
    const nLen = Math.floor(h.dur * SAMPLE_RATE);
    let lp = 0;
    for (let i = 0; i < nLen && startIdx + i < len; i++) {
      const t = i / SAMPLE_RATE;
      const attack = Math.min(1, t / 0.008);
      const release = Math.min(1, (h.dur - t) / 0.06);
      const env = attack * release;

      let s = 0;
      for (const f of freqs) {
        const vib = 1 + 0.004 * Math.sin(2 * Math.PI * 18 * t);
        const phase = (f * vib * t) % 1;
        s += (phase * 2 - 1) * 0.22; // Sawtooth brass harmonic
      }
      lp += 0.28 * (s - lp);
      const out = Math.tanh(lp * 1.9) * env * 0.62;
      left[startIdx + i] += out;
      right[startIdx + i] += out;
    }
  }

  return encodeStereoWav(left, right);
}

function generateBaDumTss() {
  const totalSec = 1.65;
  const len = Math.floor(totalSec * SAMPLE_RATE);
  const left = new Float32Array(len);
  const right = new Float32Array(len);

  let seed = 4242;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed / 1073741823.5) - 1;
  };

  // Ba (Tom 1 at 0.05s)
  for (let i = 0; i < SAMPLE_RATE * 0.22; i++) {
    const t = i / SAMPLE_RATE;
    const f = 175 * Math.exp(-t * 4.5) + 85;
    const val = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 14) * 0.72;
    const idx = Math.floor(0.05 * SAMPLE_RATE) + i;
    left[idx] += val * 0.9;
    right[idx] += val * 0.65;
  }

  // Dum (Snare at 0.26s)
  for (let i = 0; i < SAMPLE_RATE * 0.24; i++) {
    const t = i / SAMPLE_RATE;
    const body = Math.sin(2 * Math.PI * 195 * t) * Math.exp(-t * 22) * 0.55;
    const snap = rand() * Math.exp(-t * 18) * 0.55;
    const idx = Math.floor(0.26 * SAMPLE_RATE) + i;
    left[idx] += (body + snap) * 0.75;
    right[idx] += (body + snap) * 0.85;
  }

  // Tss (Crash cymbal at 0.54s)
  let prev = 0;
  for (let i = 0; i < SAMPLE_RATE * 1.05; i++) {
    const t = i / SAMPLE_RATE;
    const n = rand();
    const hp = n - prev * 0.85; // High-pass metallic hiss
    prev = n;
    const val = hp * Math.exp(-t * 3.8) * Math.min(1, t / 0.005) * 0.52;
    const idx = Math.floor(0.54 * SAMPLE_RATE) + i;
    if (idx < len) {
      left[idx] += val * 0.78;
      right[idx] += val * 0.92;
    }
  }

  return encodeStereoWav(left, right);
}

export const STARTER_PRESETS = [
  {
    id: 'preset-toc-toc-8d',
    name: 'Toc-Toc 8D (Esq → Dir)',
    category: '8D Troll',
    filename: 'toc-toc-8d-lr.wav',
    isPreset: true,
    color: '#8b5cf6',
    hotkey: 'Ctrl+Alt+Numpad1',
    volume: 1.0,
    spatialMode: 'normal', // Already binaurally panned L -> R
    generator: generateTocToc8D
  },
  {
    id: 'preset-toc-toc-porta',
    name: 'Toc-Toc Porta (Realista)',
    category: 'Realista',
    filename: 'toc-toc-porta-valorant.wav',
    isPreset: true,
    color: '#f59e0b',
    hotkey: 'Ctrl+Alt+Numpad2',
    volume: 1.0,
    spatialMode: 'door',
    generator: generateTocTocDoorMonoFriendly
  },
  {
    id: 'preset-ping-falso',
    name: 'Ping Alerta Falso',
    category: 'Notificação',
    filename: 'alerta-discord-fake.wav',
    isPreset: true,
    color: '#3b82f6',
    hotkey: 'Ctrl+Alt+Numpad3',
    volume: 0.9,
    spatialMode: 'normal',
    generator: generateFakePing
  },
  {
    id: 'preset-suspense-8d',
    name: 'Suspense Órbita 8D',
    category: '8D Troll',
    filename: 'riser-suspense-8d.wav',
    isPreset: true,
    color: '#ec4899',
    hotkey: 'Ctrl+Alt+Numpad4',
    volume: 0.9,
    spatialMode: 'orbit',
    generator: generateSuspense8D
  },
  {
    id: 'preset-airhorn',
    name: 'Buzina Clássica',
    category: 'Meme',
    filename: 'airhorn-meme.wav',
    isPreset: true,
    color: '#ef4444',
    hotkey: 'Ctrl+Alt+Numpad5',
    volume: 0.75,
    spatialMode: 'normal',
    generator: generateAirhorn
  },
  {
    id: 'preset-badumtss',
    name: 'Ba-Dum-Tss!',
    category: 'Meme',
    filename: 'ba-dum-tss.wav',
    isPreset: true,
    color: '#10b981',
    hotkey: 'Ctrl+Alt+Numpad6',
    volume: 0.9,
    spatialMode: 'normal',
    generator: generateBaDumTss
  }
];

export function ensurePresetSounds(presetsDir = DEFAULT_PRESETS_DIR) {
  fs.mkdirSync(presetsDir, { recursive: true });
  for (const preset of STARTER_PRESETS) {
    const filePath = path.join(presetsDir, preset.filename);
    if (!fs.existsSync(filePath)) {
      const wavBuffer = preset.generator();
      fs.writeFileSync(filePath, wavBuffer);
    }
  }
}
