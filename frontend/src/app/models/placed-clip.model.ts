/**
 * Representa una instancia concreta de un AudioSample colocada en una pista
 * dentro de la línea temporal del proyecto.
 *
 * No duplica los metadatos del sample; lo referencia a través de `sampleId`.
 */
export interface PlacedClip {
  /** Identificador único de esta instancia de clip (generado incluso antes de persistir en BD). */
  id: string;
  /** Referencia al `id` del AudioSample original en la biblioteca. */
  sampleId: string;
  /** Posición de inicio en la línea temporal, expresada en beats (>= 0, comenzando en 0). */
  startBeat: number;
  /** Duración musical asignada al clip en la línea temporal, expresada en beats (> 0). */
  durationBeats: number;
  /** Ganancia individual del clip en escala lineal (rango 0 a 1). */
  volume: number;
  /** Si es true, este clip concreto queda silenciado durante la reproducción. */
  muted: boolean;
  /**
   * Multiplicador opcional de velocidad/tempo individual del clip (por defecto 1).
   * Ejemplos: 0.5 (mitad de velocidad / half-time), 1 (normal), 2 (doble velocidad / double-time).
   * Nota: Al aplicarse sobre AudioBufferSourceNode.playbackRate, también modifica el tono (pitch).
   */
  playbackRateMultiplier?: number;
}
