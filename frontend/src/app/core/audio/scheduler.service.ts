import { Injectable, OnDestroy, inject, signal } from '@angular/core';
import { ProjectService } from '../../features/project/project.service';
import { SampleLibraryService } from '../../features/sample-library/sample-library.service';
import { AudioSample, PlacedClip, isLoopSample } from '../../models';
import { AudioCacheService } from './audio-cache.service';
import { AudioEngineService } from './audio-engine.service';
import { AudioLoaderService } from './audio-loader.service';
import {
  beatsToSeconds,
  getAdjustedDuration,
  getPlaybackRate,
  getTotalBeats,
  secondsToBeats,
} from './audio-math';

export type PlaybackState = 'stopped' | 'playing' | 'paused';

export interface ClipPlaybackTiming {
  /** Factor de velocidad aplicado al AudioBufferSourceNode. */
  playbackRate: number;
  /** Duración musical asignada al clip en segundos al BPM actual del proyecto. */
  musicalDurationSeconds: number;
  /** Duración física real del audio tras aplicar playbackRate (en segundos). */
  adjustedSampleDurationSeconds: number;
  /** Duración efectiva de reproducción (evita solapamientos si el audio excede el hueco musical). */
  effectivePlayDurationSeconds: number;
}

/**
 * Calcula los parámetros temporales exactos de reproducción para un clip.
 * Función pura exportada para facilitar verificación y tests unitarios.
 *
 * Comportamiento documentado:
 * - Si el sample es un `loop`, se adapta al tempo mediante `playbackRate = targetBpm / originalBpm`.
 * - Si el sample es un `one-shot`, mantiene `playbackRate = 1`.
 * - Si la duración musical del clip (`durationBeats`) no coincide con la duración física
 *   ajustada del sample, se usa `Math.min(musicalDurationSeconds, adjustedSampleDurationSeconds)`
 *   para evitar solapamientos accidentales con el siguiente clip sin introducir silencios forzados.
 */
export function computeClipPlaybackTiming(
  clip: PlacedClip,
  sample: AudioSample,
  projectBpm: number,
  bufferDurationSeconds?: number
): ClipPlaybackTiming {
  const baseRate = isLoopSample(sample)
    ? getPlaybackRate(sample.originalBpm, projectBpm)
    : 1;

  const multiplier =
    clip.playbackRateMultiplier !== undefined &&
    Number.isFinite(clip.playbackRateMultiplier) &&
    clip.playbackRateMultiplier > 0
      ? clip.playbackRateMultiplier
      : 1;

  const playbackRate = baseRate * multiplier;
  const physicalDuration = bufferDurationSeconds ?? sample.duration;
  const musicalDurationSeconds = beatsToSeconds(clip.durationBeats, projectBpm);
  const adjustedSampleDurationSeconds = getAdjustedDuration(physicalDuration, playbackRate);
  const effectivePlayDurationSeconds = Math.min(
    musicalDurationSeconds,
    adjustedSampleDurationSeconds
  );

  return {
    playbackRate,
    musicalDurationSeconds,
    adjustedSampleDurationSeconds,
    effectivePlayDurationSeconds,
  };
}

/**
 * Scheduler con programación anticipada (Look-ahead) basado en el patrón "A Tale of Two Clocks".
 *
 * Funcionamiento:
 * - Un temporizador ligero en JS se despierta cada `LOOKAHEAD_MS` (25ms).
 * - Comprueba qué eventos musicales caen dentro de la ventana futura `SCHEDULE_AHEAD_TIME_SEC` (100ms)
 *   usando `AudioContext.currentTime` como único reloj de precisión.
 * - Programa los clips en el reloj de hardware sin realizar nunca descargas de red en el bucle.
 * - Al cambiar el BPM durante la reproducción (estrategia MVP documentada), captura el beat
 *   musical actual, detiene los nodos programados al tempo antiguo y reprograma limpiamente desde
 *   ese mismo beat con el nuevo tempo para evitar duplicados o desfases.
 */
@Injectable({
  providedIn: 'root',
})
export class SchedulerService implements OnDestroy {
  private readonly audioEngine = inject(AudioEngineService);
  private readonly audioLoader = inject(AudioLoaderService);
  private readonly audioCache = inject(AudioCacheService);
  private readonly projectService = inject(ProjectService);
  private readonly sampleLibrary = inject(SampleLibraryService);

  /** Intervalo del despertador JS en milisegundos. */
  readonly LOOKAHEAD_MS = 25;
  /** Ventana de programación anticipada hacia el futuro en segundos de reloj de audio. */
  readonly SCHEDULE_AHEAD_TIME_SEC = 0.1;
  /** Resolución de paso del scheduler en beats (0.25 = semicorchea). */
  readonly STEP_SIZE_BEATS = 0.25;

  private readonly playbackStateSignal = signal<PlaybackState>('stopped');
  private readonly currentBeatSignal = signal<number>(0);
  private readonly isLoadingAudioSignal = signal<boolean>(false);
  private readonly lastErrorSignal = signal<string | null>(null);

  readonly playbackState = this.playbackStateSignal.asReadonly();
  readonly currentBeat = this.currentBeatSignal.asReadonly();
  readonly isLoadingAudio = this.isLoadingAudioSignal.asReadonly();
  readonly lastError = this.lastErrorSignal.asReadonly();

  private schedulerTimerId: ReturnType<typeof setInterval> | null = null;
  private animationFrameId: number | null = null;

  /** Beat musical desde el que parte el ancla actual de reproducción. */
  private anchorBeat = 0;
  /** Instante de AudioContext.currentTime correspondiente a `anchorBeat`. */
  private anchorAudioTime = 0;
  /** Siguiente paso en beats que el scheduler evaluará. */
  private nextStepBeat = 0;
  /** Instante exacto de AudioContext.currentTime correspondiente a `nextStepBeat`. */
  private nextStepAudioTime = 0;
  /** BPM activo en el ciclo actual de programación. */
  private activeBpm = 120;

  /**
   * Precarga los samples necesarios del proyecto y comienza (o reanuda) la reproducción sincronizada.
   */
  async play(): Promise<void> {
    if (this.playbackStateSignal() === 'playing') {
      return;
    }

    this.lastErrorSignal.set(null);

    try {
      const ctx = await this.audioEngine.ensureContextRunning();
      const project = this.projectService.project();

      // Precarga previa obligatoria: NUNCA se descargan archivos dentro del tick del Scheduler.
      const samplesToLoad = this.resolveProjectSamples();
      if (samplesToLoad.length > 0) {
        this.isLoadingAudioSignal.set(true);
        await this.audioLoader.preloadSamples(samplesToLoad, ctx);
        this.isLoadingAudioSignal.set(false);
      }

      this.syncMixToEngine();

      const startBeat = this.playbackStateSignal() === 'paused' ? this.currentBeatSignal() : 0;
      this.startSchedulingFromBeat(startBeat, project.bpm);
    } catch (err) {
      this.isLoadingAudioSignal.set(false);
      const message = err instanceof Error ? err.message : String(err);
      this.lastErrorSignal.set(message);
      this.stop();
    }
  }

  /** Pausa la reproducción conservando la posición musical exacta en beats. */
  pause(): void {
    if (this.playbackStateSignal() !== 'playing') {
      return;
    }

    const pausedBeat = this.computeLivePlayheadBeat();
    this.stopTimersAndSources();
    this.currentBeatSignal.set(pausedBeat);
    this.playbackStateSignal.set('paused');
  }

  /** Detiene la reproducción y devuelve el cabezal al beat 0. */
  stop(): void {
    this.stopTimersAndSources();
    this.currentBeatSignal.set(0);
    this.anchorBeat = 0;
    this.playbackStateSignal.set('stopped');
  }

  /** Reinicia la reproducción desde el inicio (beat 0). */
  async restart(): Promise<void> {
    this.stop();
    await this.play();
  }

  /**
   * Reprograma limpiamente la reproducción cuando cambia el BPM en caliente.
   * Estrategia MVP: detiene los nodos programados al BPM anterior y reanuda desde el
   * beat musical actual para evitar solapamientos, eventos duplicados o desfases.
   */
  onBpmChanged(newBpm: number): void {
    if (!Number.isFinite(newBpm) || newBpm <= 0) return;
    if (this.playbackStateSignal() !== 'playing') {
      this.activeBpm = newBpm;
      return;
    }

    const liveBeat = this.computeLivePlayheadBeat();
    this.stopTimersAndSources();
    this.startSchedulingFromBeat(liveBeat, newBpm);
  }

  /** Sincroniza el volumen maestro y el mezclador de pistas con el motor de audio en tiempo real. */
  syncMixToEngine(): void {
    const project = this.projectService.project();
    this.audioEngine.setMasterVolume(project.masterVolume);
    this.audioEngine.syncAllTracksMix(project.tracks);
  }

  /**
   * Previsualiza un sample de la biblioteca (precargándolo si aún no está en caché).
   */
  async previewLibrarySample(sample: AudioSample): Promise<void> {
    this.lastErrorSignal.set(null);
    try {
      const ctx = await this.audioEngine.ensureContextRunning();
      const buffer = await this.audioLoader.loadSample(sample, ctx);
      await this.audioEngine.previewSample(buffer);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.lastErrorSignal.set(message);
    }
  }

  ngOnDestroy(): void {
    this.stop();
  }

  /**
   * Inicia el reloj interno desde una posición musical conocida (`startBeat`) y un `bpm`.
   */
  private startSchedulingFromBeat(startBeat: number, bpm: number): void {
    const project = this.projectService.project();
    const totalBeats = getTotalBeats(
      project.totalBars,
      project.timeSignature,
      project.barTimeSignatures
    );
    const normalizedBeat = ((startBeat % totalBeats) + totalBeats) % totalBeats;

    // Pequeño margen inicial (35ms) para garantizar que el primer evento no quede en el pasado.
    const leadInSec = 0.035;
    const startAudioTime = this.audioEngine.getCurrentTime() + leadInSec;

    this.activeBpm = bpm;
    this.anchorBeat = normalizedBeat;
    this.anchorAudioTime = startAudioTime;

    // Si arrancamos en mitad de un clip (tras Pause o cambio de BPM), disparamos su tramo restante.
    this.scheduleOngoingClipsAtBeat(normalizedBeat, startAudioTime, bpm);

    // Alineamos el primer paso del bucle lookahead al siguiente múltiplo de STEP_SIZE_BEATS
    // (o exactamente en normalizedBeat si coincide con la rejilla).
    const remainder = normalizedBeat % this.STEP_SIZE_BEATS;
    if (remainder < 1e-9) {
      this.nextStepBeat = normalizedBeat;
      this.nextStepAudioTime = startAudioTime;
    } else {
      const deltaToNextStep = this.STEP_SIZE_BEATS - remainder;
      this.nextStepBeat = (normalizedBeat + deltaToNextStep) % totalBeats;
      this.nextStepAudioTime = startAudioTime + beatsToSeconds(deltaToNextStep, bpm);
    }

    this.currentBeatSignal.set(normalizedBeat);
    this.playbackStateSignal.set('playing');

    // Ejecutamos el primer tick de inmediato antes de iniciar el intervalo periódico.
    this.schedulerTick();
    this.schedulerTimerId = setInterval(() => this.schedulerTick(), this.LOOKAHEAD_MS);
    this.startPlayheadVisualLoop();
  }

  /**
   * Tick del Look-ahead Scheduler:
   * Recorre todos los pasos musicales que caen dentro de `[now, now + SCHEDULE_AHEAD_TIME_SEC]`
   * y programa los clips que comienzan en cada ventana de paso.
   */
  private schedulerTick(): void {
    if (this.playbackStateSignal() !== 'playing') {
      return;
    }

    const project = this.projectService.project();
    const totalBeats = getTotalBeats(
      project.totalBars,
      project.timeSignature,
      project.barTimeSignatures
    );
    const lookaheadHorizon = this.audioEngine.getCurrentTime() + this.SCHEDULE_AHEAD_TIME_SEC;
    const stepDurationSec = beatsToSeconds(this.STEP_SIZE_BEATS, this.activeBpm);

    while (this.nextStepAudioTime < lookaheadHorizon) {
      const stepStartBeat = this.nextStepBeat;
      const stepEndBeat = stepStartBeat + this.STEP_SIZE_BEATS;

      this.scheduleClipsStartingInRange(stepStartBeat, stepEndBeat, this.nextStepAudioTime);

      this.nextStepAudioTime += stepDurationSec;
      this.nextStepBeat += this.STEP_SIZE_BEATS;

      if (this.nextStepBeat >= totalBeats - 1e-9) {
        this.nextStepBeat = this.nextStepBeat - totalBeats;
        if (this.nextStepBeat < 1e-9) {
          this.nextStepBeat = 0;
        }
      }
    }
  }

  /**
   * Programa todos los clips cuyo `startBeat` cae en `[stepStartBeat, stepEndBeat)`.
   * Usa estrictamente AudioCacheService (nunca inicia descargas de red).
   */
  private scheduleClipsStartingInRange(
    stepStartBeat: number,
    stepEndBeat: number,
    stepAudioTime: number
  ): void {
    const project = this.projectService.project();
    const hasAnySolo = project.tracks.some((t) => t.solo);

    for (const track of project.tracks) {
      const trackAudible = !track.muted && (!hasAnySolo || track.solo);
      if (!trackAudible) continue;

      for (const clip of track.clips) {
        if (clip.muted) continue;

        if (clip.startBeat >= stepStartBeat - 1e-9 && clip.startBeat < stepEndBeat - 1e-9) {
          const sample = this.sampleLibrary.getSampleById(clip.sampleId);
          const buffer = sample ? this.audioCache.get(sample.id) : undefined;
          if (!sample || !buffer) continue;

          const subStepBeats = Math.max(0, clip.startBeat - stepStartBeat);
          const exactWhen = stepAudioTime + beatsToSeconds(subStepBeats, this.activeBpm);
          const timing = computeClipPlaybackTiming(clip, sample, this.activeBpm, buffer.duration);

          this.audioEngine.scheduleClipPlayback({
            trackId: track.id,
            buffer,
            when: exactWhen,
            offsetSeconds: 0,
            durationSeconds: timing.effectivePlayDurationSeconds,
            playbackRate: timing.playbackRate,
            clipVolume: clip.volume,
          });
        }
      }
    }
  }

  /**
   * Cuando se reanuda desde una posición intermedia (Pause o cambio de BPM),
   * programa los clips que ya habían empezado antes de `beat` y siguen sonando en `beat`.
   */
  private scheduleOngoingClipsAtBeat(beat: number, startAudioTime: number, bpm: number): void {
    const project = this.projectService.project();
    const hasAnySolo = project.tracks.some((t) => t.solo);

    for (const track of project.tracks) {
      const trackAudible = !track.muted && (!hasAnySolo || track.solo);
      if (!trackAudible) continue;

      for (const clip of track.clips) {
        if (clip.muted) continue;

        const clipEndBeat = clip.startBeat + clip.durationBeats;
        if (clip.startBeat < beat - 1e-9 && clipEndBeat > beat + 1e-9) {
          const sample = this.sampleLibrary.getSampleById(clip.sampleId);
          const buffer = sample ? this.audioCache.get(sample.id) : undefined;
          if (!sample || !buffer) continue;

          const timing = computeClipPlaybackTiming(clip, sample, bpm, buffer.duration);
          const elapsedBeats = beat - clip.startBeat;
          const elapsedContextSec = beatsToSeconds(elapsedBeats, bpm);
          const offsetBufferSec = elapsedContextSec * timing.playbackRate;

          if (offsetBufferSec >= buffer.duration) continue;

          const remainingDurationSec = timing.effectivePlayDurationSeconds - elapsedContextSec;
          if (remainingDurationSec <= 0.005) continue;

          this.audioEngine.scheduleClipPlayback({
            trackId: track.id,
            buffer,
            when: startAudioTime,
            offsetSeconds: offsetBufferSec,
            durationSeconds: remainingDurationSec,
            playbackRate: timing.playbackRate,
            clipVolume: clip.volume,
          });
        }
      }
    }
  }

  private resolveProjectSamples(): AudioSample[] {
    const sampleIds = this.projectService.getReferencedSampleIds();
    const resolved: AudioSample[] = [];
    for (const id of sampleIds) {
      const sample = this.sampleLibrary.getSampleById(id);
      if (sample) {
        resolved.push(sample);
      }
    }
    return resolved;
  }

  private computeLivePlayheadBeat(): number {
    const project = this.projectService.project();
    const totalBeats = getTotalBeats(
      project.totalBars,
      project.timeSignature,
      project.barTimeSignatures
    );
    const elapsedSec = Math.max(0, this.audioEngine.getCurrentTime() - this.anchorAudioTime);
    const elapsedBeats = secondsToBeats(elapsedSec, this.activeBpm);
    return (this.anchorBeat + elapsedBeats) % totalBeats;
  }

  private startPlayheadVisualLoop(): void {
    if (typeof requestAnimationFrame === 'undefined') {
      return;
    }

    const update = () => {
      if (this.playbackStateSignal() !== 'playing') {
        this.animationFrameId = null;
        return;
      }
      this.currentBeatSignal.set(this.computeLivePlayheadBeat());
      this.animationFrameId = requestAnimationFrame(update);
    };

    this.animationFrameId = requestAnimationFrame(update);
  }

  private stopTimersAndSources(): void {
    if (this.schedulerTimerId !== null) {
      clearInterval(this.schedulerTimerId);
      this.schedulerTimerId = null;
    }
    if (this.animationFrameId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    this.audioEngine.stopAllActiveSources();
  }
}
