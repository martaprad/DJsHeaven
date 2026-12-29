#!/usr/bin/env node
/**
 * DJsHeaven - Local Dev Sample Generator (Zero Dependencies)
 *
 * Generates mathematically exact, phase-clean 16-bit PCM WAV files (44.1 kHz)
 * into ./local-audio-storage/ (gitignored) for all "source": "internal" entries
 * in data/samples.catalog.json.
 *
 * Why?
 * - Keeps binary audio files strictly out of Git.
 * - Avoids fabricating third-party attributions or bundling unverified audio.
 * - Guarantees every loop has an exact duration matching (beats * 60 / originalBpm)
 *   so you can immediately test Web Audio API synchronization and playbackRate.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const REPO_ROOT = path.resolve(__dirname, '..', '..');

const CATALOG_PATH = path.join(REPO_ROOT, 'data', 'samples.catalog.json');
const STORAGE_DIR = path.resolve(
  REPO_ROOT,
  process.env.AUDIO_STORAGE_DIR || './local-audio-storage'
);
const SAMPLE_RATE = 44100;

/** Deterministic pseudo-random generator for reproducible percussion/noise */
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** Encodes a Float32Array (-1..1) into a standard 16-bit mono PCM WAV Buffer */
function encodeWavMono16(samples, sampleRate = SAMPLE_RATE) {
  const numSamples = samples.length;
  const dataByteLength = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataByteLength);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataByteLength, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20);  // PCM format
  buffer.writeUInt16LE(1, 22);  // Mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // Byte rate
  buffer.writeUInt16LE(2, 32);  // Block align
  buffer.writeUInt16LE(16, 34); // Bits per sample
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataByteLength, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    buffer.writeInt16LE(Math.round(int16), 44 + i * 2);
  }
  return buffer;
}

/** Smooth 5ms fade-in/out at boundaries to eliminate loop click artifacts */
function applyMicroFades(samples, fadeMs = 5) {
  const fadeSamples = Math.min(Math.floor((fadeMs / 1000) * SAMPLE_RATE), Math.floor(samples.length / 4));
  for (let i = 0; i < fadeSamples; i++) {
    const gain = i / fadeSamples;
    samples[i] *= gain;
    samples[samples.length - 1 - i] *= gain;
  }
}

function midiToFreq(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function synthSample(entry) {
  const totalSamples = Math.round(entry.duration * SAMPLE_RATE);
  const out = new Float32Array(totalSamples);
  const rand = mulberry32(hashString(entry.id));
  const bpm = entry.originalBpm || 120;
  const beatDur = 60 / bpm;
  const stepDur = beatDur / 4; // 16th note

  // A minor pentatonic / Pop 2000s chord notes (MIDI)
  const bassNotes = [45, 45, 52, 48, 43, 43, 48, 50]; // A2, E3, C3, G2...
  const arpNotes = [69, 72, 76, 79, 76, 72, 74, 71];  // A4, C5, E5, G5...
  const chordSet = [
    [57, 60, 64], // Am
    [53, 57, 60], // F
    [60, 64, 67], // C
    [55, 59, 62], // G
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;
    const beatPos = t / beatDur;
    const beatPhase = beatPos % 1;
    const stepIndex = Math.floor(t / stepDur);
    const stepPhase = (t % stepDur) / stepDur;
    let value = 0;

    switch (entry.category) {
      case 'drums': {
        if (entry.type === 'one-shot') {
          const env = Math.exp(-t * 4.5);
          value = (rand() * 2 - 1) * env * 0.5 + Math.sin(2 * Math.PI * 3200 * t) * env * 0.12;
        } else {
          // Kick on every beat (four-on-floor)
          const kickFreq = 52 + 120 * Math.exp(-beatPhase * 28);
          const kickEnv = Math.exp(-beatPhase * 12);
          const kick = Math.sin(2 * Math.PI * kickFreq * beatPhase * beatDur) * kickEnv * 0.7;

          // Snare / clap on beats 1 and 3
          const beatInBar = Math.floor(beatPos) % 4;
          let snare = 0;
          if (beatInBar === 1 || beatInBar === 3) {
            const snareEnv = Math.exp(-beatPhase * 18);
            snare = ((rand() * 2 - 1) * 0.45 + Math.sin(2 * Math.PI * 195 * t) * 0.2) * snareEnv;
          }

          // Off-beat hi-hat on 8th notes
          const eighthPhase = (beatPos * 2) % 1;
          const hatEnv = Math.exp(-eighthPhase * 35);
          const hat = (rand() * 2 - 1) * hatEnv * 0.22;

          value = kick + snare + hat;
        }
        break;
      }

      case 'bass': {
        if (entry.type === 'one-shot') {
          const f = 90 * Math.exp(-t * 2.2) + 32;
          value = Math.sin(2 * Math.PI * f * t) * Math.exp(-t * 2.8) * 0.75;
        } else {
          const note = bassNotes[Math.floor(beatPos * 2) % bassNotes.length];
          const octaveBoost = stepIndex % 2 === 1 ? 12 : 0;
          const freq = midiToFreq(note + octaveBoost * (entry.id.includes('octave') ? 1 : 0));
          const env = Math.exp(-stepPhase * 4.5);
          // Warm saw + sub sine blend
          const saw = 2 * ((t * freq) % 1) - 1;
          const sub = Math.sin(2 * Math.PI * freq * t);
          value = (saw * 0.28 + sub * 0.55) * env * 0.7;
        }
        break;
      }

      case 'synth': {
        if (entry.type === 'one-shot') {
          const f = 1400 * Math.exp(-t * 9) + 120;
          value = (2 * ((t * f) % 1) - 1) * Math.exp(-t * 6) * 0.45;
        } else if (entry.id.includes('pad')) {
          const chord = chordSet[Math.floor(beatPos / 2) % chordSet.length];
          for (const midi of chord) {
            const f = midiToFreq(midi);
            value += (Math.sin(2 * Math.PI * f * t) + 0.35 * Math.sin(2 * Math.PI * (f * 1.004) * t)) * 0.16;
          }
        } else {
          const note = arpNotes[stepIndex % arpNotes.length];
          const f = midiToFreq(note);
          const env = Math.exp(-stepPhase * 5.2);
          const s1 = 2 * ((t * f) % 1) - 1;
          const s2 = 2 * ((t * f * 1.006) % 1) - 1;
          value = (s1 + s2) * 0.22 * env;
        }
        break;
      }

      case 'keys': {
        const chord = chordSet[Math.floor(beatPos / 2) % chordSet.length];
        const env = entry.type === 'one-shot' ? Math.exp(-t * 4.5) : Math.exp(-((beatPos * 2) % 1) * 5.5);
        for (const midi of chord) {
          const f = midiToFreq(midi + 12);
          value += (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(4 * Math.PI * f * t)) * 0.18 * env;
        }
        break;
      }

      case 'vocals': {
        const note = arpNotes[Math.floor(beatPos * 2) % arpNotes.length] - 12;
        const f = midiToFreq(note);
        const env = entry.type === 'one-shot' ? Math.exp(-t * 5) : Math.sin(Math.PI * ((beatPos * 2) % 1));
        // Simple vowel-like formant harmonic stack
        value =
          (Math.sin(2 * Math.PI * f * t) * 0.5 +
            Math.sin(2 * Math.PI * f * 2 * t) * 0.3 +
            Math.sin(2 * Math.PI * f * 3 * t) * 0.25) *
          env *
          0.45;
        break;
      }

      case 'percussion': {
        if (entry.type === 'one-shot') {
          const env = Math.exp(-t * 11);
          value = (Math.sin(2 * Math.PI * 560 * t) + Math.sin(2 * Math.PI * 845 * t)) * 0.35 * env;
        } else {
          const env = Math.exp(-stepPhase * 24);
          const accent = stepIndex % 4 === 2 ? 1 : 0.45;
          value = (rand() * 2 - 1) * env * accent * 0.4;
        }
        break;
      }

      case 'guitar': {
        const chord = chordSet[Math.floor(beatPos) % chordSet.length];
        const env = entry.type === 'one-shot' ? Math.exp(-t * 3.5) : Math.exp(-stepPhase * 7);
        for (const midi of chord) {
          const f = midiToFreq(midi);
          value += (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(6 * Math.PI * f * t)) * 0.15 * env;
        }
        break;
      }

      case 'brass-and-woodwinds': {
        const chord = chordSet[Math.floor(beatPos / 2) % chordSet.length];
        const env = entry.type === 'one-shot' ? Math.exp(-t * 4) : Math.exp(-beatPhase * 4.5);
        for (const midi of chord) {
          const f = midiToFreq(midi + 12);
          const saw = 2 * ((t * f) % 1) - 1;
          value += (saw * 0.4 + Math.sin(2 * Math.PI * f * t) * 0.6) * 0.16 * env;
        }
        break;
      }

      case 'strings': {
        const chord = chordSet[Math.floor(beatPos / 2) % chordSet.length];
        const vibrato = 1 + 0.004 * Math.sin(2 * Math.PI * 5.5 * t);
        const env = entry.id.includes('pizzicato') ? Math.exp(-stepPhase * 12) : 0.85;
        for (const midi of chord) {
          const f = midiToFreq(midi + 12) * vibrato;
          value += (Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(4 * Math.PI * f * t)) * 0.16 * env;
        }
        break;
      }

      case 'fx': {
        const progress = t / entry.duration;
        if (entry.id.includes('riser')) {
          const tone = Math.sin(2 * Math.PI * (200 + 1800 * progress * progress) * t);
          value = ((rand() * 2 - 1) * 0.4 + tone * 0.35) * progress * 0.6;
        } else if (entry.id.includes('rewind')) {
          const f = 300 + 1600 * Math.pow(1 - progress, 2);
          value = Math.sin(2 * Math.PI * f * t) * (1 - progress) * 0.55;
        } else {
          const f = 600 * Math.exp(-t * 3.2) + 60;
          value = ((rand() * 2 - 1) * 0.45 + Math.sin(2 * Math.PI * f * t) * 0.35) * Math.exp(-t * 2.5);
        }
        break;
      }

      case 'live-sounds': {
        if (entry.type === 'one-shot') {
          const swell = Math.sin(Math.PI * (t / entry.duration));
          value = (rand() * 2 - 1) * swell * 0.35;
        } else {
          const crackle = rand() > 0.996 ? (rand() * 2 - 1) * 0.6 : 0;
          value = (rand() * 2 - 1) * 0.04 + crackle;
        }
        break;
      }
    }

    out[i] = Math.max(-0.95, Math.min(0.95, value));
  }

  applyMicroFades(out, 5);
  return encodeWavMono16(out, SAMPLE_RATE);
}

function main() {
  const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
  const catalog = JSON.parse(raw);

  let generated = 0;
  for (const sample of catalog.samples) {
    if (sample.source !== 'internal') continue;
    const outPath = path.resolve(STORAGE_DIR, sample.url);
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    const wavBuffer = synthSample(sample);
    fs.writeFileSync(outPath, wavBuffer);
    generated++;
  }

  console.log(`[DJsHeaven] Generados ${generated} archivos WAV de desarrollo en: ${STORAGE_DIR}`);
}

main();
