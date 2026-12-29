import { Track } from './track.model';

/**
 * Compás musical representado como tupla [numerador, denominador].
 * Ejemplos soportados: [4, 4], [3, 4], [2, 4], [5, 4], [6, 8].
 */
export type TimeSignature = [number, number];

/**
 * Modelo raíz de una composición musical en DJsHeaven.
 * Independiente de cualquier base de datos o capa de persistencia concreta.
 */
export interface SongProject {
  /** Identificador opcional asignado cuando el proyecto se persiste en base de datos. */
  id?: string;
  /** Título del proyecto musical. */
  name: string;
  /** Descripción opcional de la composición. */
  description?: string;
  /** Tempo global del proyecto en pulsaciones por minuto (BPM > 0). */
  bpm: number;
  /** Compás por defecto del proyecto (por defecto [4, 4]). */
  timeSignature: TimeSignature;
  /**
   * Compases individuales por barra (opcional). Permite mezclar varios compases
   * en una misma línea temporal (ej. Bar 1 en 4/4, Bar 2 en 3/4, Bar 3 en 6/8).
   * Si falta alguna posición, se usa `timeSignature` como valor por defecto.
   */
  barTimeSignatures?: TimeSignature[];
  /** Duración total del bucle del proyecto expresada en compases (bars > 0). */
  totalBars: number;
  /** Volumen maestro global del proyecto en escala lineal (rango 0 a 1). */
  masterVolume: number;
  /** Lista ordenada de pistas del secuenciador. */
  tracks: Track[];
  /** Fecha de creación en formato ISO 8601 (opcional antes de persistir). */
  createdAt?: string;
  /** Fecha de última modificación en formato ISO 8601 (opcional antes de persistir). */
  updatedAt?: string;
}
