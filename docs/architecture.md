# Arquitectura de DJsHeaven

Este documento describe la separación de responsabilidades aplicada en el MVP de DJsHeaven y cómo evolucionar el sistema hacia las Fases 2 y 3 sin reescribir el motor de audio.

## Principios de diseño

1. **Separación estricta entre datos, audio e interfaz:**
   - Los modelos (`frontend/src/app/models/`) definen únicamente contratos de datos y unidades explícitas (beats para posiciones musicales, segundos para duración física).
   - El núcleo de audio (`frontend/src/app/core/audio/`) no depende de componentes visuales ni de APIs de almacenamiento concretas.
   - La interfaz (`frontend/src/app/features/`) consume Angular Signals expuestos por los servicios.

2. **Independencia del proveedor de almacenamiento:**
   - Todos los servicios obtienen URLs mediante el token `AUDIO_STORAGE_PROVIDER` (`core/config/audio-storage.config.ts`).
   - En desarrollo local apunta a `scripts/media-server/server.mjs` (`http://localhost:4100`).
   - Para migrar a Azure Blob Storage, Cloudflare R2 o Supabase Storage basta con actualizar la configuración de entorno o proveer una implementación distinta de `AudioStorageProvider`.

3. **Sin archivos binarios ni credenciales en el repositorio:**
   - Los archivos `.wav` viven en `local-audio-storage/` (ignorado en `.gitignore`).
   - Las claves de APIs externas (como Freesound OAuth2 en Fase 2) se documentan en `.env.example` y solo podrán residir en el backend o scripts de importación, nunca en el bundle del frontend.

## Mapa de módulos

| Capa | Ruta | Responsabilidad |
|---|---|---|
| Modelos | `frontend/src/app/models/` | Interfaces `AudioSample` (Discriminated Union), `PlacedClip`, `Track`, `SongProject`. |
| Configuración | `frontend/src/app/core/config/` | Abstracción `AudioStorageProvider` e inyección por entorno. |
| Matemáticas | `frontend/src/app/core/audio/audio-math.ts` | Conversiones puras BPM ↔ segundos ↔ `playbackRate` con validación estricta. |
| Caché | `frontend/src/app/core/audio/audio-cache.service.ts` | `Map<string, AudioBuffer>` compartido para reutilización de memoria. |
| Carga | `frontend/src/app/core/audio/audio-loader.service.ts` | `fetch` con CORS, deduplicación de descargas en vuelo y `decodeAudioData()`. |
| Motor | `frontend/src/app/core/audio/audio-engine.service.ts` | `AudioContext` único, buses de mezcla (`GainNode`, `StereoPannerNode`) y ciclo de vida de `AudioBufferSourceNode`. |
| Scheduler | `frontend/src/app/core/audio/scheduler.service.ts` | Reloj *Look-ahead* (25ms / 100ms), transporte y reprogramación ante cambios de BPM. |
| Biblioteca | `frontend/src/app/features/sample-library/` | Carga del catálogo JSON, validación de atribuciones externas y filtrado. |
| Proyecto | `frontend/src/app/features/project/` | Estado del `SongProject`, generación de IDs únicos y barra de transporte. |
| Línea temporal | `frontend/src/app/features/timeline/` | Rejilla 4/4, colocación/arrastre de clips y cabezal sincronizado. |
| Mezclador | `frontend/src/app/features/mixer/` | Controles de volumen, panorama estéreo, Mute y Solo por pista. |
| Almacenamiento externo | `data/`, `scripts/media-server/`, `scripts/import-samples/` | Catálogo JSON, servidor HTTP con CORS, generador local de WAV y validador. |
