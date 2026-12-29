#!/usr/bin/env node
/**
 * DJsHeaven - Sample Catalog Validator
 *
 * Validates data/samples.catalog.json before publishing or running locally:
 * - Unique IDs and valid categories/types/sources
 * - Loop samples MUST have positive originalBpm and beats
 * - Loop duration MUST match (beats * 60 / originalBpm) within tolerance
 * - Third-party samples (freesound, external, user-upload) MUST include
 *   verified author, license, and sourceUrl (plus externalId for freesound)
 * - Optionally checks whether referenced WAV files exist in AUDIO_STORAGE_DIR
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
const CHECK_FILES = process.argv.includes('--check-files');

const VALID_CATEGORIES = new Set([
  'drums',
  'vocals',
  'percussion',
  'synth',
  'brass-and-woodwinds',
  'keys',
  'guitar',
  'bass',
  'fx',
  'strings',
  'live-sounds',
]);
const VALID_TYPES = new Set(['loop', 'one-shot']);
const VALID_SOURCES = new Set(['internal', 'freesound', 'external', 'user-upload']);

function validate() {
  const raw = fs.readFileSync(CATALOG_PATH, 'utf8');
  const catalog = JSON.parse(raw);

  if (!Array.isArray(catalog.samples)) {
    throw new Error('El catálogo debe contener un array "samples".');
  }

  const seenIds = new Set();
  const errors = [];

  for (const s of catalog.samples) {
    const label = s.id || '<sin-id>';

    if (!s.id || typeof s.id !== 'string') {
      errors.push(`${label}: falta "id" válido.`);
    } else if (seenIds.has(s.id)) {
      errors.push(`${label}: "id" duplicado.`);
    } else {
      seenIds.add(s.id);
    }

    if (!VALID_CATEGORIES.has(s.category)) {
      errors.push(`${label}: categoría inválida "${s.category}".`);
    }
    if (!VALID_TYPES.has(s.type)) {
      errors.push(`${label}: tipo inválido "${s.type}".`);
    }
    if (!VALID_SOURCES.has(s.source)) {
      errors.push(`${label}: fuente inválida "${s.source}".`);
    }
    if (typeof s.duration !== 'number' || !Number.isFinite(s.duration) || s.duration <= 0) {
      errors.push(`${label}: duration debe ser un número positivo en segundos.`);
    }

    if (s.type === 'loop') {
      if (typeof s.originalBpm !== 'number' || s.originalBpm <= 0) {
        errors.push(`${label}: un loop requiere originalBpm positivo.`);
      }
      if (typeof s.beats !== 'number' || s.beats <= 0) {
        errors.push(`${label}: un loop requiere beats positivo.`);
      }
      if (s.originalBpm > 0 && s.beats > 0) {
        const expectedSec = (60 / s.originalBpm) * s.beats;
        if (Math.abs(s.duration - expectedSec) > 0.02) {
          errors.push(
            `${label}: duration (${s.duration}s) no coincide con ${s.beats} beats a ${s.originalBpm} BPM (${expectedSec.toFixed(4)}s).`
          );
        }
      }
    }

    if (s.source !== 'internal') {
      if (!s.author || !s.license || !s.sourceUrl) {
        errors.push(
          `${label}: los samples externos (${s.source}) requieren author, license y sourceUrl verificados.`
        );
      }
      if (s.source === 'freesound' && !s.externalId) {
        errors.push(`${label}: los samples de Freesound requieren externalId.`);
      }
    }

    if (CHECK_FILES && s.url && !/^https?:\/\//i.test(s.url)) {
      const filePath = path.resolve(STORAGE_DIR, s.url);
      if (!fs.existsSync(filePath)) {
        errors.push(`${label}: archivo no encontrado en almacenamiento local (${filePath}).`);
      }
    }
  }

  if (errors.length > 0) {
    console.error(`[Catalog Validator] Se encontraron ${errors.length} error(es):`);
    for (const err of errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  console.log(
    `[Catalog Validator] OK: ${catalog.samples.length} samples validados correctamente.` +
      (CHECK_FILES ? ' Todos los archivos locales existen.' : '')
  );
}

validate();
