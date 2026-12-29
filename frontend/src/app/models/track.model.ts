import { PlacedClip } from './placed-clip.model';

/**
 * Representa una pista horizontal del secuenciador y su tira de canal en el mezclador.
 */
export interface Track {
  /** Identificador único de la pista (generado incluso antes de persistir en BD). */
  id: string;
  /** Nombre visible de la pista (ej. 'Batería', 'Bajo', 'Sintetizador'). */
  name: string;
  /** Color hexadecimal usado para identificar la pista y sus clips en la interfaz. */
  color: string;
  /** Volumen de la pista en escala lineal (rango 0 a 1). */
  volume: number;
  /** Panorama estéreo para StereoPannerNode (rango -1 izquierda total, 0 centro, +1 derecha total). */
  pan: number;
  /** Si es true, silencia toda la pista. */
  muted: boolean;
  /** Si alguna pista tiene solo = true, únicamente suenan las pistas con solo activo. */
  solo: boolean;
  /** Colección de clips colocados sobre esta pista. */
  clips: PlacedClip[];
}
