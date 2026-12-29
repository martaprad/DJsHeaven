import { Injectable, inject } from '@angular/core';
import { AudioSample } from '../../models';
import { AUDIO_STORAGE_PROVIDER } from '../config/audio-storage.config';
import { AudioCacheService } from './audio-cache.service';

export type AudioLoadErrorCode = 'CORS_OR_NETWORK' | 'HTTP_ERROR' | 'DECODE_ERROR';

/**
 * Error tipado para distinguir problemas de CORS/red, HTTP (404/500) y decodificación de audio.
 */
export class AudioLoadError extends Error {
  constructor(
    public readonly code: AudioLoadErrorCode,
    public readonly sampleId: string,
    public readonly resolvedUrl: string,
    message: string,
    public readonly status?: number
  ) {
    super(message);
    this.name = 'AudioLoadError';
  }
}

/**
 * Servicio encargado de descargar archivos de audio desde el almacenamiento externo
 * mediante fetch() y decodificarlos con AudioContext.decodeAudioData().
 *
 * Características clave:
 * - Consulta primero AudioCacheService para evitar descargas repetidas.
 * - Deduplica descargas simultáneas en vuelo para un mismo `sampleId`.
 * - Clasifica errores de CORS/red, HTTP y decodificación.
 * - No hardcodea URLs: delega la resolución al AudioStorageProvider inyectado.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioLoaderService {
  private readonly storageProvider = inject(AUDIO_STORAGE_PROVIDER);
  private readonly audioCache = inject(AudioCacheService);

  /** Promesas en curso indexadas por sampleId para evitar descargas duplicadas simultáneas. */
  private readonly inFlightRequests = new Map<string, Promise<AudioBuffer>>();

  /**
   * Descarga y decodifica un sample, reutilizando caché o descarga en curso si existe.
   */
  loadSample(sample: AudioSample, audioContext: BaseAudioContext): Promise<AudioBuffer> {
    const cached = this.audioCache.get(sample.id);
    if (cached) {
      return Promise.resolve(cached);
    }

    const existingPromise = this.inFlightRequests.get(sample.id);
    if (existingPromise) {
      return existingPromise;
    }

    const resolvedUrl = this.storageProvider.resolveSampleUrl(sample.url);
    const loadPromise = this.fetchAndDecode(sample.id, resolvedUrl, audioContext).finally(() => {
      this.inFlightRequests.delete(sample.id);
    });

    this.inFlightRequests.set(sample.id, loadPromise);
    return loadPromise;
  }

  /**
   * Precarga en paralelo un conjunto de samples (deduplicados por ID) antes de iniciar el Scheduler.
   */
  async preloadSamples(
    samples: AudioSample[],
    audioContext: BaseAudioContext
  ): Promise<Map<string, AudioBuffer>> {
    const uniqueSamples = new Map<string, AudioSample>();
    for (const sample of samples) {
      uniqueSamples.set(sample.id, sample);
    }

    const entries = await Promise.all(
      Array.from(uniqueSamples.values()).map(async (sample) => {
        const buffer = await this.loadSample(sample, audioContext);
        return [sample.id, buffer] as const;
      })
    );

    return new Map(entries);
  }

  /** Número de descargas actualmente en vuelo (útil para diagnóstico y tests). */
  get activeDownloadsCount(): number {
    return this.inFlightRequests.size;
  }

  private async fetchAndDecode(
    sampleId: string,
    resolvedUrl: string,
    audioContext: BaseAudioContext
  ): Promise<AudioBuffer> {
    let response: Response;
    try {
      response = await fetch(resolvedUrl, { mode: 'cors' });
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error);
      throw new AudioLoadError(
        'CORS_OR_NETWORK',
        sampleId,
        resolvedUrl,
        `No se pudo descargar "${sampleId}" desde ${resolvedUrl}. Verifica que el servidor de audio esté activo y con CORS habilitado. (${details})`
      );
    }

    if (!response.ok) {
      throw new AudioLoadError(
        'HTTP_ERROR',
        sampleId,
        resolvedUrl,
        `Error HTTP ${response.status} al descargar "${sampleId}" desde ${resolvedUrl}.`,
        response.status
      );
    }

    let arrayBuffer: ArrayBuffer;
    try {
      arrayBuffer = await response.arrayBuffer();
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error);
      throw new AudioLoadError(
        'CORS_OR_NETWORK',
        sampleId,
        resolvedUrl,
        `Error al leer los bytes de "${sampleId}": ${details}`
      );
    }

    try {
      // slice(0) evita problemas con buffers transferidos/desconectados en ciertos navegadores.
      const audioBuffer = await audioContext.decodeAudioData(arrayBuffer.slice(0));
      this.audioCache.set(sampleId, audioBuffer);
      return audioBuffer;
    } catch (error) {
      const details = error instanceof Error ? error.message : String(error);
      throw new AudioLoadError(
        'DECODE_ERROR',
        sampleId,
        resolvedUrl,
        `No se pudo decodificar el archivo de audio "${sampleId}" (${resolvedUrl}): ${details}`
      );
    }
  }
}
