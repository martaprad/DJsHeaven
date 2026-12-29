import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

/**
 * Contrato independiente del proveedor de almacenamiento externo de audio.
 *
 * Permite sustituir el servidor local de archivos por Azure Blob Storage,
 * Cloudflare R2, Supabase Storage, un proxy de Freesound o un servidor propio
 * sin modificar AudioLoaderService, AudioEngineService ni SchedulerService.
 */
export interface AudioStorageProvider {
  /** Devuelve la URL completa del archivo de catálogo JSON. */
  getCatalogUrl(): string;
  /**
   * Resuelve la ruta relativa de un sample (ej. 'samples/drums/kick.wav')
   * a una URL descargable por fetch(). Si ya es una URL absoluta (http/https), la conserva.
   */
  resolveSampleUrl(sampleUrl: string): string;
  /** Devuelve la URL base configurada (útil para diagnóstico en UI). */
  getBaseUrl(): string;
}

/**
 * Implementación HTTP genérica basada en URL base configurable por entorno.
 * Compatible con servidor estático local, CDN, Azure Blob, Cloudflare R2 o Supabase Storage.
 */
export class HttpAudioStorageProvider implements AudioStorageProvider {
  private readonly baseUrl: string;
  private readonly catalogPath: string;

  constructor(baseUrl: string, catalogPath = 'catalog.json') {
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.catalogPath = catalogPath.replace(/^\/+/, '');
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  getCatalogUrl(): string {
    return `${this.baseUrl}/${this.catalogPath}`;
  }

  resolveSampleUrl(sampleUrl: string): string {
    const trimmed = sampleUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) {
      return trimmed;
    }
    const cleanPath = trimmed.replace(/^\/+/, '');
    return `${this.baseUrl}/${cleanPath}`;
  }
}

/**
 * Permite sobrescribir la URL base en tiempo de ejecución (ej. despliegue en contenedores)
 * sin hardcodear direcciones dentro de los servicios.
 */
function resolveRuntimeStorageBaseUrl(): string {
  const globalObj = globalThis as { __DJSHEAVEN_CONFIG__?: { audioStorageBaseUrl?: string } };
  return globalObj.__DJSHEAVEN_CONFIG__?.audioStorageBaseUrl || environment.audioStorageBaseUrl;
}

/**
 * InjectionToken de Angular para desacoplar el almacenamiento externo del resto de la app.
 */
export const AUDIO_STORAGE_PROVIDER = new InjectionToken<AudioStorageProvider>(
  'AUDIO_STORAGE_PROVIDER',
  {
    providedIn: 'root',
    factory: () =>
      new HttpAudioStorageProvider(resolveRuntimeStorageBaseUrl(), environment.catalogPath),
  }
);
