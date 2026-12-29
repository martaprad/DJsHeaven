/**
 * Configuración de entorno para desarrollo local.
 * - audioStorageBaseUrl: servidor externo de archivos WAV (scripts/media-server/server.mjs)
 * - apiBaseUrl: API REST en FastAPI + PostgreSQL RLS (backend/)
 */
export const environment = {
  production: false,
  audioStorageBaseUrl: 'http://localhost:4100',
  catalogPath: 'catalog.json',
  apiBaseUrl: 'http://localhost:8000',
};
