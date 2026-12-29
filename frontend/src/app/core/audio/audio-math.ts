import { TimeSignature } from '../../models';

/**
 * Utilidades matemáticas puras para el cálculo temporal y sincronización de audio.
 *
 * Convenciones del MVP:
 * - Compás base 4/4: 1 beat equivale a 1 negra (quarter note) y 1 compás = 4 beats.
 * - Posiciones musicales en beats comenzando desde 0.
 * - Duraciones físicas de archivos de audio en segundos.
 * - Los valores devueltos NO se redondean para preservar precisión sub-milisegundo en el Scheduler.
 *
 * Notas importantes sobre sincronización:
 * - Modificar `playbackRate` en un AudioBufferSourceNode ajusta la velocidad de reproducción
 *   proporcionalmente al BPM, pero TAMBIÉN modifica el tono (pitch) del audio.
 *   El Time Stretching independiente del tono queda fuera del alcance del MVP (Fase 3).
 * - Si un clip tiene una `durationBeats` menor que la duración natural ajustada del sample,
 *   el Scheduler detiene la reproducción al concluir `durationBeats` para evitar solapamientos.
 *   Si `durationBeats` es mayor que la duración ajustada del sample, el sample termina antes
 *   sin rellenarse automáticamente (evitando repeticiones implícitas inesperadas).
 */

function assertPositiveFinite(value: number, name: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} debe ser un número finito mayor que 0. Valor recibido: ${value}`);
  }
}

function assertNonNegativeFinite(value: number, name: string): void {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new RangeError(
      `${name} debe ser un número finito mayor o igual que 0. Valor recibido: ${value}`
    );
  }
}

/**
 * Calcula la duración exacta de 1 beat (una negra) en segundos para un BPM dado.
 * Fórmula: 60 / bpm
 */
export function getBeatDuration(bpm: number): number {
  assertPositiveFinite(bpm, 'bpm');
  return 60 / bpm;
}

/**
 * Calcula el factor `playbackRate` necesario para adaptar un loop grabado a `originalBpm`
 * al tempo actual del proyecto (`targetBpm`).
 * Fórmula: targetBpm / originalBpm
 *
 * Nota: En Web Audio API nativo, cambiar `playbackRate` también altera el pitch.
 */
export function getPlaybackRate(originalBpm: number, targetBpm: number): number {
  assertPositiveFinite(originalBpm, 'originalBpm');
  assertPositiveFinite(targetBpm, 'targetBpm');
  return targetBpm / originalBpm;
}

/**
 * Calcula la duración física resultante (en segundos) de un sample al reproducirlo
 * con un `playbackRate` concreto.
 * Fórmula: originalDuration / playbackRate
 */
export function getAdjustedDuration(originalDuration: number, playbackRate: number): number {
  assertPositiveFinite(originalDuration, 'originalDuration');
  assertPositiveFinite(playbackRate, 'playbackRate');
  return originalDuration / playbackRate;
}

/**
 * Convierte la posición musical de inicio de un clip (`startBeat`) a segundos
 * relativos al inicio de la canción (beat 0).
 * Fórmula: startBeat * getBeatDuration(bpm)
 */
export function getClipStartTime(startBeat: number, bpm: number): number {
  assertNonNegativeFinite(startBeat, 'startBeat');
  return startBeat * getBeatDuration(bpm);
}

/**
 * Convierte cualquier cantidad de beats (>= 0) a segundos a un BPM dado.
 */
export function beatsToSeconds(beats: number, bpm: number): number {
  assertNonNegativeFinite(beats, 'beats');
  return beats * getBeatDuration(bpm);
}

/**
 * Convierte un intervalo en segundos (>= 0) a beats al BPM dado.
 */
export function secondsToBeats(seconds: number, bpm: number): number {
  assertNonNegativeFinite(seconds, 'seconds');
  return seconds / getBeatDuration(bpm);
}

/** Compases musicales soportados en la línea temporal. */
export const SUPPORTED_TIME_SIGNATURES: readonly TimeSignature[] = [
  [4, 4],
  [3, 4],
  [2, 4],
  [5, 4],
  [6, 8],
];

/** Representa la geometría musical exacta de un compás dentro de la línea temporal. */
export interface BarLayout {
  /** Índice del compás comenzando en 0. */
  barIndex: number;
  /** Compás asignado a esta barra [numerador, denominador]. */
  timeSignature: TimeSignature;
  /** Beat (en negras) donde comienza esta barra. */
  startBeat: number;
  /** Número de pulsos/celdas en esta barra (= numerador). */
  beatCount: number;
  /** Duración de cada celda expresada en negras (4 / denominador). */
  beatStep: number;
  /** Duración total de esta barra expresada en negras (beatCount * beatStep). */
  durationBeats: number;
}

/**
 * Calcula la duración de un único compás expresada en beats de negra (quarter notes).
 * Ejemplos: 4/4 -> 4, 3/4 -> 3, 2/4 -> 2, 5/4 -> 5, 6/8 -> 3 (6 corcheas de 0.5).
 */
export function getBarDurationBeats(timeSignature: TimeSignature): number {
  const [numerator, denominator] = timeSignature;
  assertPositiveFinite(numerator, 'numerator');
  assertPositiveFinite(denominator, 'denominator');
  return numerator * (4 / denominator);
}

/**
 * Construye el mapa secuencial de todos los compases del proyecto, permitiendo combinar
 * distintos compases (ej. 4/4 + 3/4 + 6/8) en una misma línea temporal.
 */
export function getProjectBarLayouts(
  totalBars: number,
  defaultTimeSignature: TimeSignature = [4, 4],
  barTimeSignatures?: TimeSignature[]
): BarLayout[] {
  assertPositiveFinite(totalBars, 'totalBars');
  const layouts: BarLayout[] = [];
  let cursorBeat = 0;

  for (let i = 0; i < totalBars; i++) {
    const ts = barTimeSignatures?.[i] ?? defaultTimeSignature;
    const [numerator, denominator] = ts;
    assertPositiveFinite(numerator, 'numerator');
    assertPositiveFinite(denominator, 'denominator');

    const beatStep = 4 / denominator;
    const durationBeats = numerator * beatStep;

    layouts.push({
      barIndex: i,
      timeSignature: [numerator, denominator],
      startBeat: cursorBeat,
      beatCount: numerator,
      beatStep,
      durationBeats,
    });

    cursorBeat += durationBeats;
  }

  return layouts;
}

/**
 * Calcula el número total de beats (en negras) de un proyecto.
 * Soporta tanto compás uniforme como múltiples compases por barra (`barTimeSignatures`).
 */
export function getTotalBeats(
  totalBars: number,
  timeSignature: TimeSignature = [4, 4],
  barTimeSignatures?: TimeSignature[]
): number {
  if (!barTimeSignatures || barTimeSignatures.length === 0) {
    assertPositiveFinite(totalBars, 'totalBars');
    return totalBars * getBarDurationBeats(timeSignature);
  }
  return getProjectBarLayouts(totalBars, timeSignature, barTimeSignatures).reduce(
    (sum, bar) => sum + bar.durationBeats,
    0
  );
}

/**
 * Traduce un beat continuo del cabezal a número de compás (1-based), pulso dentro del compás
 * y el compás activo en esa posición.
 */
export function getPositionAtBeat(
  beat: number,
  layouts: BarLayout[]
): { barNumber: number; pulseInBar: number; timeSignature: TimeSignature } {
  if (layouts.length === 0) {
    return { barNumber: 1, pulseInBar: 1, timeSignature: [4, 4] };
  }

  const safeBeat = Math.max(0, beat);
  for (const bar of layouts) {
    const barEnd = bar.startBeat + bar.durationBeats;
    if (safeBeat < barEnd - 1e-9) {
      const offsetInBar = safeBeat - bar.startBeat;
      const pulseInBar = offsetInBar / bar.beatStep + 1;
      return {
        barNumber: bar.barIndex + 1,
        pulseInBar,
        timeSignature: bar.timeSignature,
      };
    }
  }

  const last = layouts[layouts.length - 1];
  return {
    barNumber: last.barIndex + 1,
    pulseInBar: last.beatCount,
    timeSignature: last.timeSignature,
  };
}

/**
 * Acota un número dentro de un rango [min, max].
 */
export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) {
    return min;
  }
  return Math.min(max, Math.max(min, value));
}
