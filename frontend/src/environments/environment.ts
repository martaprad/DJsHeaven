/**
 * Configuración de entorno para producción.
 * Sustituye `audioStorageBaseUrl` y `apiBaseUrl` por las URLs públicas de despliegue.
 */
export const environment = {
  production: true,
  audioStorageBaseUrl: 'http://localhost:4100',
  catalogPath: 'catalog.json',
  apiBaseUrl: 'http://localhost:8000',
};
