/**
 * Categorías musicales disponibles en la biblioteca de samples.
 */
export type SampleCategory =
  | 'drums'
  | 'vocals'
  | 'percussion'
  | 'synth'
  | 'brass-and-woodwinds'
  | 'keys'
  | 'guitar'
  | 'bass'
  | 'fx'
  | 'strings'
  | 'live-sounds';

/**
 * Comportamiento temporal del sample:
 * - 'loop': ciclo rítmico/melódico cuantizado que se sincroniza al BPM del proyecto.
 * - 'one-shot': disparo puntual (impacto, FX, crash) que mantiene su velocidad original.
 */
export type SampleType = 'loop' | 'one-shot';

/**
 * Origen del recurso de audio para trazabilidad y gestión de licencias.
 */
export type SampleSource = 'internal' | 'freesound' | 'external' | 'user-upload';

/**
 * Propiedades comunes a cualquier sample de la biblioteca.
 */
export interface BaseAudioSample {
  /** Identificador único del sample en el catálogo. */
  id: string;
  /** Nombre legible mostrado en la interfaz. */
  name: string;
  /**
   * Ruta relativa dentro del proveedor de almacenamiento (ej. 'samples/drums/kick.wav')
   * o URL completa resuelta por AudioStorageProvider.
   */
  url: string;
  /** Categoría instrumental o sonora para filtrado. */
  category: SampleCategory;
  /** Duración física real del archivo de audio, expresada en segundos (> 0). */
  duration: number;
  /** Tonalidad musical opcional (ej. 'Am', 'C', 'F#m'). */
  musicalKey?: string;
  /** Origen del archivo de audio. */
  source: SampleSource;
  /** Identificador del recurso en la plataforma externa (ej. ID en Freesound). */
  externalId?: string;
  /** Enlace a la ficha original del recurso externo. */
  sourceUrl?: string;
  /** Licencia verificada del archivo de audio (ej. 'CC0-1.0', 'CC-BY-4.0'). */
  license?: string;
  /** Autor o creador original del archivo de audio. */
  author?: string;
  /** Etiquetas libres para búsqueda en la biblioteca. */
  tags?: string[];
}

/**
 * Sample de tipo loop: exige obligatoriamente BPM original y duración musical en beats
 * mediante Discriminated Union para garantizar la sincronización segura en el Scheduler.
 */
export interface LoopAudioSample extends BaseAudioSample {
  type: 'loop';
  /** Tempo original al que fue grabado o generado el loop, en BPM (> 0). */
  originalBpm: number;
  /** Duración musical del loop expresada en beats / negras (> 0, ej. 4 u 8 en 4/4). */
  beats: number;
}

/**
 * Sample de tipo one-shot: no requiere BPM ni número de beats obligatorios
 * y se reproduce a playbackRate = 1 por defecto.
 */
export interface OneShotAudioSample extends BaseAudioSample {
  type: 'one-shot';
  /** BPM informativo opcional, no usado para time-scaling por defecto. */
  originalBpm?: number;
  /** Duración orientativa en beats para representación visual en la rejilla. */
  beats?: number;
}

/**
 * Unión discriminada que representa cualquier entrada válida del catálogo de samples.
 */
export type AudioSample = LoopAudioSample | OneShotAudioSample;

/**
 * Estructura del archivo JSON del catálogo de samples.
 */
export interface SampleCatalog {
  version: string;
  description?: string;
  samples: AudioSample[];
}

/**
 * Type guard para estrechar un AudioSample a LoopAudioSample.
 */
export function isLoopSample(sample: AudioSample): sample is LoopAudioSample {
  return sample.type === 'loop';
}

/**
 * Indica si el sample procede de una fuente externa de terceros.
 */
export function isThirdPartySample(sample: AudioSample): boolean {
  return sample.source !== 'internal';
}

/**
 * Valida que los samples de terceros incluyan metadatos mínimos de origen,
 * autor y licencia antes de ser publicados o utilizados en la biblioteca.
 */
export function hasRequiredThirdPartyAttribution(sample: AudioSample): boolean {
  if (!isThirdPartySample(sample)) {
    return true;
  }

  const hasBaseMetadata =
    Boolean(sample.author?.trim()) &&
    Boolean(sample.license?.trim()) &&
    Boolean(sample.sourceUrl?.trim());

  if (sample.source === 'freesound') {
    return hasBaseMetadata && Boolean(sample.externalId?.trim());
  }

  return hasBaseMetadata;
}
