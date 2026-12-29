# Motor de Audio y Scheduler (Web Audio API)

## 1. Grafo de nodos de audio

`AudioEngineService` mantiene un único `AudioContext` creado de forma diferida para cumplir la política de reproducción automática (*autoplay*) de los navegadores modernos:

```mermaid
flowchart LR
  SRC["AudioBufferSourceNode\n(1 uso por disparo)"] --> CG["Clip GainNode\n(clip.volume)"]
  CG --> TG["Track GainNode\n(track.volume / mute / solo)"]
  TG --> TP["Track StereoPannerNode\n(track.pan: -1..+1)"]
  TP --> MG["Master GainNode\n(project.masterVolume)"]
  MG --> DST["AudioContext.destination"]
```

- Cada `AudioBuffer` decodificado se guarda una única vez en `AudioCacheService` (`Map<string, AudioBuffer>`).
- Aunque el `AudioBuffer` se reutiliza indefinidamente, cada reproducción crea un nuevo `AudioBufferSourceNode` y lo desconecta al dispararse su evento `onended`.

## 2. Look-ahead Scheduler

El hilo principal de JavaScript puede sufrir micro-bloqueos por renderizado o interacción del usuario. Para evitar desfases audibles:

- **`LOOKAHEAD_MS = 25`:** El temporizador JS inspecciona el estado cada 25 ms.
- **`SCHEDULE_AHEAD_TIME_SEC = 0.1`:** Cada tick programa con precisión todos los eventos que caerán en los próximos 100 ms del reloj de hardware `AudioContext.currentTime`.
- **`STEP_SIZE_BEATS = 0.25`:** Resolución de semicorchea para recorrer la línea temporal y capturar cualquier `clip.startBeat` (incluso posiciones fraccionarias dentro del paso).
- **Cero descargas dentro del Scheduler:** Antes de arrancar el reloj, `SchedulerService.play()` invoca `AudioLoaderService.preloadSamples()` para todos los samples referenciados por el proyecto. Durante el bucle de reproducción solo se consulta `AudioCacheService`.

## 3. Reglas de sincronización de Loops y One-Shots

La función pura `computeClipPlaybackTiming()` aplica las siguientes reglas:

1. **Loops (`type === 'loop'`):**
   - `playbackRate = targetBpm / sample.originalBpm`.
   - La duración física ajustada es `buffer.duration / playbackRate`.
   - **Efecto sobre el tono:** Al no aplicar *Time Stretching* (Fase 3), aumentar o reducir el `playbackRate` sube o baja proporcionalmente el tono (*pitch*).
2. **One-Shots (`type === 'one-shot'`):**
   - Mantienen `playbackRate = 1` para no deformar impactos o efectos.
3. **Desajuste entre duración musical del clip y duración física del sample:**
   - Si `clip.durationBeats` (en segundos al BPM actual) es menor que la duración ajustada del sample, `source.stop(when + effectiveDuration)` corta limpiamente el audio al final del bloque para evitar solapamientos con el clip siguiente.
   - Si `clip.durationBeats` es mayor que la duración ajustada del sample, el audio finaliza de forma natural sin rellenarse automáticamente.

## 4. Estrategia ante cambios de BPM durante la reproducción (MVP)

Cuando el usuario modifica el BPM mientras el secuenciador está reproduciendo:
1. Se calcula el beat musical exacto actual a partir de `AudioContext.currentTime - anchorAudioTime`.
2. Se detienen inmediatamente los `AudioBufferSourceNode` programados al tempo anterior (`stopAllActiveSources()`).
3. Se reprograma la reproducción desde ese mismo beat musical con el nuevo BPM, reanudando cualquier clip que ya estuviera sonando en ese instante con su `offset` de buffer recalculado.

Esto garantiza que nunca queden eventos duplicados ni clips fuera de fase tras cambiar el tempo.
