# DJsHeaven Studio

Aplicación web de secuenciación musical por bloques inspirada en los editores de loops de los años 2000 (*Pop Maker*, *eJay*), construida con **Angular 20**, **TypeScript** y **Web Audio API nativo**.

> **Aviso importante:** Este es un proyecto **personal, educativo, recreativo y sin ánimo de lucro**, creado con el objetivo de aprender arquitectura frontend modular, programación de audio en tiempo real en el navegador y buenas prácticas de ingeniería de software. **No es un producto comercial.**

---

## Estado del proyecto: Implementado vs. Planificado

### Funcionalidades implementadas (Fase 1 + Fase 2 Backend/Persistencia)
- **Biblioteca de samples desacoplada** con catálogo JSON inicial de **36 samples WAV** repartidos en 11 categorías musicales (`drums`, `bass`, `synth`, `vocals`, `percussion`, `keys`, `guitar`, `brass-and-woodwinds`, `strings`, `fx`, `live-sounds`).
- **Almacenamiento externo de audio** fuera del código fuente del frontend y fuera del repositorio Git, servido por un servidor HTTP local con soporte **CORS** y abstracción `AudioStorageProvider`.
- **Motor de audio nativo (`Web Audio API`)** con un único `AudioContext`, grafo de ganancia por clip/pista/master (`GainNode`) y panorama estéreo (`StereoPannerNode`).
- **Caché de `AudioBuffer` en memoria (`Map<string, AudioBuffer>`)** y deduplicación de descargas simultáneas.
- **Scheduler con programación anticipada (*Look-ahead*)** sincronizado mediante `AudioContext.currentTime`, con controles **Play, Pause, Stop, Reiniciar** y **cambio de BPM en caliente**.
- **Línea temporal interactiva con múltiples compases (`4/4`, `3/4`, `2/4`, `5/4`, `6/8`) por barra**, arrastrar y soltar (*drag & drop*), colocación por clic, movimiento de clips, cabezal animado, **Mini DJ Clip Deck** (plato giratorio, duración en beats, velocidad/pitch por clip y volumen individual) y gestión de pistas (renombrables en línea, añadir/eliminar, Mute, Solo, volumen, pan).
- **Exportación nativa a `.wav` (PCM 16-bit estéreo 44.1 kHz)** mediante `OfflineAudioContext` sin librerías externas.
- **Backend REST en FastAPI + PostgreSQL 17 (`backend/`)** con **Argon2id**, **JWT Bearer**, **Row-Level Security (RLS)** en `songs` y `users`, funciones `SECURITY DEFINER`, **Docker (`Dockerfile` + `docker-compose.yml`)** y modo prueba + registro/login simple + guardar/cargar canciones desde el frontend.
- **Plantilla Demo Y2K** de 4 compases sincronizados lista para probar el motor al instante.
- **Tests unitarios** en frontend (Karma + Jasmine) y backend (`pytest`).

### Funcionalidades planificadas (Pendientes)
- Proveedores de almacenamiento en la nube (Azure Blob Storage, Cloudflare R2, Supabase Storage).
- Integración con Freesound API (vía backend / scripts OAuth2).
- Subida de samples por el usuario, *Time Stretching* (conservación de tono), efectos/EQ, automatizaciones y exportación comprimida a MP3.

---

## Tecnologías utilizadas

- **Frontend:** Angular `20.0` (Standalone Components, Signals, Zoneless Change Detection), TypeScript `5.8`, CSS nativo.
- **Motor de audio:** Web Audio API nativo del navegador (sin librerías externas de audio).
- **Servidor local de medios y utilidades:** Node.js `22+` (módulos nativos `node:http`, `node:fs`, `node:path`, cero dependencias externas).
- **Testing:** Jasmine + Karma (`ChromeHeadless`).

---

## Arquitectura general

```mermaid
flowchart LR
  subgraph Storage["Almacenamiento Externo (Fuera de Git)"]
    JSON["data/samples.catalog.json"]
    WAVS["local-audio-storage/*.wav\n(o Azure Blob / R2 / Supabase)"]
    MEDIA["Servidor HTTP Media\n(CORS habilitado)"]
    JSON --> MEDIA
    WAVS --> MEDIA
  end

  subgraph Frontend["Frontend Angular 20 (Zoneless)"]
    CFG["AudioStorageProvider\n(InjectionToken)"]
    LIB["SampleLibraryService"]
    LOAD["AudioLoaderService\n(fetch + decodeAudioData)"]
    CACHE["AudioCacheService\nMap&lt;string, AudioBuffer&gt;"]
    PROJ["ProjectService\n(SongProject / Track / PlacedClip)"]
    MATH["audio-math.ts\n(Fórmulas puras)"]
    SCHED["SchedulerService\n(Look-ahead 25ms / 100ms)"]
    ENG["AudioEngineService\n(AudioContext / Gain / Panner)"]
    UI["UI Features\n(Transport · Browser · Timeline · Mixer)"]

    MEDIA -- "HTTP + CORS" --> CFG
    CFG --> LIB
    CFG --> LOAD
    LOAD <--> CACHE
    PROJ --> SCHED
    LIB --> SCHED
    CACHE --> SCHED
    MATH --> SCHED
    SCHED --> ENG
    UI <--> PROJ
    UI <--> LIB
    UI <--> SCHED
  end
```

Documentación técnica detallada en:
- [`docs/architecture.md`](./docs/architecture.md)
- [`docs/audio-engine.md`](./docs/audio-engine.md)

---

## Modelo de datos y relaciones

Los modelos residen en `frontend/src/app/models/`:

- **`AudioSample`** (*Discriminated Union* entre `LoopAudioSample` y `OneShotAudioSample`): metadatos del archivo original. La unión discriminada garantiza en tiempo de compilación que todo `loop` incluya `originalBpm` (BPM) y `beats` (pulsos), mientras que `duration` se expresa siempre en **segundos**. Para recursos externos exige metadatos verificados de `author`, `license` y `sourceUrl`.
- **`PlacedClip`**: instancia colocada en una pista. Referencia al sample mediante `sampleId` (sin duplicar metadatos). Guarda `startBeat` y `durationBeats` en **beats** (comenzando en `0`), además de `volume` (`0..1`) y `muted`.
- **`Track`**: pista horizontal del secuenciador con `id` único, `name`, `color`, `volume` (`0..1`), `pan` (`-1..+1`), `muted`, `solo` y su array de `clips`.
- **`SongProject`**: documento raíz del proyecto con `bpm`, `timeSignature` (`[4, 4]`), `totalBars`, `masterVolume` y `tracks`.

```mermaid
classDiagram
  SongProject "1" *-- "1..*" Track : tracks
  Track "1" *-- "0..*" PlacedClip : clips
  PlacedClip "*" --> "1" AudioSample : sampleId
```

---

## Conceptos musicales y matemáticas de audio

### Conceptos clave
- **BPM (*Beats Per Minute*):** Velocidad de la canción medida en pulsos (negras) por minuto.
- **Beat (Pulso):** Unidad base de la línea temporal en compás `4/4`. Cada compás (*bar*) contiene `4` beats numerados desde `0`.
- **Loop:** Fragmento musical cíclico grabado a un `originalBpm` concreto y con un número exacto de `beats` (ej. 4 u 8 beats) pensado para repetirse sin cortes y adaptarse al tempo del proyecto.
- **One-shot:** Sonido puntual (un plato *crash*, un impacto FX, un *zap*) que se reproduce a su velocidad original (`playbackRate = 1`).

### Sincronización mediante `playbackRate`
En Web Audio API nativo, cada `AudioBufferSourceNode` expone la propiedad `playbackRate`. Para adaptar un loop grabado a `originalBpm` al tempo elegido por el usuario (`targetBpm`), se escala su velocidad proporcionalmente:

- **Duración de 1 beat (segundos):**
  $$\text{beatDuration} = \frac{60}{\text{bpm}}$$
- **Factor de velocidad (`playbackRate`):**
  $$\text{playbackRate} = \frac{\text{targetBpm}}{\text{originalBpm}}$$
- **Duración física ajustada del sample (segundos):**
  $$\text{adjustedDuration} = \frac{\text{originalDuration}}{\text{playbackRate}}$$
- **Instante de inicio de un clip (segundos desde el beat 0):**
  $$\text{clipStartTime} = \text{startBeat} \times \frac{60}{\text{bpm}}$$

**Ejemplo comprobado en los tests unitarios:** Un loop de `4 beats` grabado a `120 BPM` dura exactamente `2.0 s`. Al reproducirlo a `140 BPM`:
- `playbackRate = 140 / 120 ≈ 1.166666667`
- `adjustedDuration = 2.0 / (140 / 120) ≈ 1.714285714 s`
- Duración musical de 4 beats a 140 BPM = `4 * (60 / 140) ≈ 1.714285714 s` (coincidencia exacta).

> **Nota sobre el tono (pitch):** Alterar `playbackRate` en `AudioBufferSourceNode` modifica tanto la velocidad como el tono (igual que acelerar un vinilo). El *Time Stretching* con preservación de tono está planificado para la Fase 3.

### Funcionamiento del Scheduler (*Look-ahead*)
Los temporizadores de JavaScript (`setInterval`) sufren pequeñas variaciones por el renderizado del navegador. Para lograr precisión musical, `SchedulerService` aplica el patrón *"A Tale of Two Clocks"*:
1. Precarga en caché todos los samples del proyecto **antes** de arrancar el bucle (nunca hay `fetch()` dentro del Scheduler).
2. Un temporizador ligero se ejecuta cada **25 ms** (`LOOKAHEAD_MS`).
3. En cada tick revisa los pasos musicales (resolución de `0.25` beats) que caen dentro de una ventana futura de **100 ms** (`SCHEDULE_AHEAD_TIME_SEC`) respecto al reloj de hardware `AudioContext.currentTime`.
4. Programa cada clip mediante `source.start(when, offset)` y `source.stop(when + effectiveDuration)` usando la duración mínima entre el hueco musical y la duración física ajustada para evitar solapamientos.
5. Si cambia el BPM durante la reproducción (estrategia MVP), detiene los nodos programados al tempo anterior y reprograma limpiamente desde el beat musical actual.

### Carga, caché y por qué el almacenamiento de audio es externo
- **Por qué los WAV no están en Git ni en `frontend/public/`:** Los archivos de audio sin comprimir (`.wav`) engordan rápidamente el historial de Git, ralentizan los clones, mezclan licencias de terceros con el código fuente y acoplan el despliegue del frontend a los activos multimedia.
- **Estrategia:** El frontend resuelve todas las rutas a través de `AudioStorageProvider`. `AudioLoaderService` descarga con `fetch(..., { mode: 'cors' })`, deduplica peticiones simultáneas al mismo sample, decodifica con `AudioContext.decodeAudioData()` y guarda el resultado en `AudioCacheService` (`Map<string, AudioBuffer>`).

---

## Instalación y ejecución local

### Requisitos previos
- **Node.js** `20+` (probado con `v22.14.0`) y **npm** `10+`.

### 1. Configurar variables de entorno
Copia el archivo de ejemplo (no subas `.env` a Git):
```powershell
Copy-Item .env.example .env
```

### 2. Instalar dependencias del frontend
```powershell
Set-Location frontend
npm install
Set-Location ..
```

### 3. Generar los 36 samples WAV locales de desarrollo (fuera de Git)
```powershell
node scripts/import-samples/generate-dev-samples.mjs
node scripts/import-samples/validate-catalog.mjs --check-files
```
Esto crea los archivos `.wav` dentro de `local-audio-storage/` (ignorado por `.gitignore`) y verifica matemáticamente la coherencia entre `duration`, `originalBpm` y `beats`.

### 4. Levantar el servidor externo de archivos de audio (Terminal 1)
```powershell
node scripts/media-server/server.mjs
```
El servidor escucha por defecto en `http://localhost:4100` con CORS habilitado para `http://localhost:4200`.

### 5. Levantar el backend FastAPI + PostgreSQL 17 (Terminal 2 — opcional para guardar canciones)

**Opción A — En Docker (conectado a tu PostgreSQL 17 local en Windows):**
Configura `DOCKER_DATABASE_URL` y `JWT_SECRET_KEY` en `.env` y ejecuta:
```powershell
docker compose up --build
```
*(Si quieres probar también un PostgreSQL 17 aislado dentro de Docker con `backend/db/init.sql` automático, ejecuta `docker compose --profile docker-db up --build` cambiando `host.docker.internal` por `db` en `DOCKER_DATABASE_URL`).*

**Opción B — Nativo en tu equipo (Python 3.12+):**
```powershell
Set-Location backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```
Documentación interactiva Swagger disponible en `http://localhost:8000/docs`.

### 6. Levantar el frontend Angular (Terminal 3)
```powershell
Set-Location frontend
npm start
```
Abre `http://localhost:4200` en tu navegador: puedes usar la app en **Modo Prueba** (pulsando **★ Demo Y2K** y **▶ Play**) o abrir **👤 Modo Prueba · Entrar** para crear una cuenta y guardar/cargar tus composiciones en PostgreSQL.

---

## Cómo añadir nuevos samples externos verificados

1. Descarga únicamente archivos cuya licencia hayas verificado individualmente (priorizando **WAV** con licencia **CC0** desde [Freesound](https://freesound.org/) o [OpenGameArt](https://opengameart.org/)).
2. Coloca el archivo en `local-audio-storage/samples/<categoria>/<nombre>.wav`.
3. Añade su entrada en `data/samples.catalog.json` indicando **obligatoriamente** `author`, `license`, `sourceUrl` (y `externalId` si procede de Freesound), junto con su duración real en segundos y, si es `loop`, su `originalBpm` y `beats`.
4. Registra la atribución en [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md).
5. Ejecuta el validador antes de probar:
   ```powershell
   node scripts/import-samples/validate-catalog.mjs --check-files
   ```

---

## Ejecución de tests y compilación

Desde la carpeta `frontend/`:
```powershell
# Ejecutar tests unitarios en Chrome Headless
npx ng test --watch=false --browsers=ChromeHeadless

# Compilación de producción (incluye verificación estricta de TypeScript y plantillas Angular)
npm run build
```

---

## Referencias técnicas y musicales

### Documentación técnica oficial
- **Web Audio API (MDN):** https://developer.mozilla.org/en-US/docs/Web/API/Web_Audio_API
- **AudioBufferSourceNode (MDN):** https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode
- **AudioBufferSourceNode.playbackRate (MDN):** https://developer.mozilla.org/en-US/docs/Web/API/AudioBufferSourceNode/playbackRate
- **BaseAudioContext.decodeAudioData (MDN):** https://developer.mozilla.org/en-US/docs/Web/API/BaseAudioContext/decodeAudioData
- **TypeScript Handbook — Everyday Types:** https://www.typescriptlang.org/docs/handbook/2/everyday-types.html

### Referencias musicales y fuentes de bibliotecas
- **Freesound:** https://freesound.org/
- **Freesound API (referencia futura Fase 2, aún no integrada):** https://freesound.org/docs/api/ · [Autenticación](https://freesound.org/docs/api/authentication.html) · [Términos de uso](https://freesound.org/docs/api/terms_of_use.html) · [Recursos APIv2](https://freesound.org/docs/api/resources_apiv2.html)
- **Freesound Loop Dataset (referencia para futura curación CC0):** https://zenodo.org/records/3967852 *(Nota: si se incorporan audios de este dataset en el futuro, deberá citarse su referencia académica oficial y DOI `10.5281/zenodo.3967852`; actualmente ningún archivo del dataset está incluido).*
- **OpenGameArt:** https://opengameart.org/
- **Creative Commons CC0 1.0 Universal:** https://creativecommons.org/publicdomain/zero/1.0/
- **Splice Instruments (referencia exclusiva de organización de categorías; no se utiliza ningún audio de Splice):** https://splice.com/sounds/instruments

---

## Licencias y atribuciones de terceros

Consulta [`THIRD_PARTY_NOTICES.md`](./THIRD_PARTY_NOTICES.md) para consultar la separación entre licencia del código fuente, licencias de los samples, licencias de dependencias npm y condiciones de uso de APIs externas.

---

## Limitaciones actuales

- Los 36 samples iniciales son archivos WAV sintetizados localmente mediante script (`source: "internal"`) para permitir pruebas inmediatas sin incluir binarios de terceros sin verificar.
- El cambio de BPM altera el tono (*pitch*) al usar `playbackRate` nativo sin *Time Stretching*.
- Los proyectos viven en memoria del navegador (sin guardado en base de datos hasta la Fase 2).
- No hay un linter ESLint configurado todavía en `frontend/package.json` (la comprobación estática actual la realiza `tsc` en modo estricto y `ng build`).

---

## Roadmap

### Fase 1 — MVP (Completada)
- [x] Biblioteca inicial de 36 samples con catálogo JSON y validador.
- [x] Almacenamiento externo local con CORS y proveedor desacoplado (`AudioStorageProvider`).
- [x] Motor de audio nativo (`AudioContext`, `GainNode`, `StereoPannerNode`), caché y loader deduplicado.
- [x] Scheduler *Look-ahead* sincronizado con Play, Pause, Stop, Reiniciar y cambio de BPM.
- [x] Línea temporal 4/4, mezclador por pista y tests unitarios.

### Fase 2 — Persistencia e integración (Parcialmente completada)
- [x] Backend FastAPI + PostgreSQL 17 con Argon2id, JWT y Row-Level Security (RLS) en `users` y `songs`.
- [x] Modo prueba + registro/login simple + guardado y carga de proyectos desde el frontend.
- [x] Contenerización con `Dockerfile` y `docker-compose.yml`.
- [ ] Proveedor de almacenamiento en nube (Azure Blob Storage / Cloudflare R2 / Supabase Storage).
- [ ] Integración backend/script de importación con Freesound API (OAuth2).

### Fase 3 — Funcionalidades avanzadas (Planificada)
- [ ] Subida de samples propios del usuario.
- [ ] *Time Stretching* con preservación de tono.
- [ ] Efectos de audio, ecualización y automatizaciones.
- [ ] Soporte de tonalidades, compases variables y exportación de canciones a WAV/MP3.
