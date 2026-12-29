import { InjectionToken } from '@angular/core';
import { environment } from '../../../environments/environment';

function resolveRuntimeApiBaseUrl(): string {
  const globalObj = globalThis as { __DJSHEAVEN_CONFIG__?: { apiBaseUrl?: string } };
  const raw = globalObj.__DJSHEAVEN_CONFIG__?.apiBaseUrl || environment.apiBaseUrl;
  return raw.replace(/\/+$/, '');
}

/**
 * URL base de la API REST de DJsHeaven (FastAPI).
 * Centralizada en un InjectionToken para evitar URLs hardcodeadas en los servicios.
 */
export const API_BASE_URL = new InjectionToken<string>('API_BASE_URL', {
  providedIn: 'root',
  factory: () => resolveRuntimeApiBaseUrl(),
});
