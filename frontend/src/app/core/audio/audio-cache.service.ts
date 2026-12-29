import { Injectable } from '@angular/core';

/**
 * Caché en memoria para AudioBuffer ya decodificados.
 *
 * Responsabilidades:
 * - Almacenar los AudioBuffer por `sampleId` usando Map<string, AudioBuffer>.
 * - Reutilizar el mismo AudioBuffer cuando un sample aparece varias veces en la línea temporal.
 * - Evitar descargas y decodificaciones redundantes.
 * - Liberar recursos de memoria cuando ya no sean necesarios.
 *
 * Nota: Nunca crea ni posee un AudioContext.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioCacheService {
  private readonly buffers = new Map<string, AudioBuffer>();

  /** Obtiene un AudioBuffer cacheado o undefined si aún no ha sido cargado. */
  get(sampleId: string): AudioBuffer | undefined {
    return this.buffers.get(sampleId);
  }

  /** Almacena (o sustituye) un AudioBuffer decodificado en caché. */
  set(sampleId: string, buffer: AudioBuffer): void {
    this.buffers.set(sampleId, buffer);
  }

  /** Comprueba si el sample ya está decodificado en memoria. */
  has(sampleId: string): boolean {
    return this.buffers.has(sampleId);
  }

  /** Elimina un único sample de la caché para liberar memoria. */
  delete(sampleId: string): boolean {
    return this.buffers.delete(sampleId);
  }

  /** Libera todos los AudioBuffer almacenados en caché. */
  clear(): void {
    this.buffers.clear();
  }

  /** Número de samples actualmente cacheados en memoria. */
  get size(): number {
    return this.buffers.size;
  }

  /** Lista de IDs de samples actualmente cacheados. */
  getCachedIds(): string[] {
    return Array.from(this.buffers.keys());
  }
}
