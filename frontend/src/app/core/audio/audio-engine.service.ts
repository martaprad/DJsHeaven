import { Injectable, OnDestroy } from '@angular/core';
import { Track } from '../../models';
import { clamp } from './audio-math';

/**
 * Parámetros precisos para disparar un AudioBufferSourceNode en el motor de audio.
 */
export interface ScheduledClipPlaybackParams {
  /** ID de la pista a cuyo bus de mezcla se conectará el clip. */
  trackId: string;
  /** AudioBuffer ya decodificado y obtenido desde la caché. */
  buffer: AudioBuffer;
  /** Instante exacto en el reloj de hardware (AudioContext.currentTime) para iniciar. */
  when: number;
  /** Desplazamiento interno dentro del AudioBuffer en segundos (0 al inicio del sample). */
  offsetSeconds: number;
  /** Duración máxima real de reproducción en segundos de reloj de audio (AudioContext). */
  durationSeconds: number;
  /** Factor de velocidad (targetBpm / originalBpm para loops; 1 para one-shots). */
  playbackRate: number;
  /** Volumen individual del clip (0..1). */
  clipVolume: number;
}

interface TrackAudioBus {
  gainNode: GainNode;
  pannerNode: StereoPannerNode;
}

/**
 * Motor de audio nativo basado en Web Audio API.
 *
 * Grafo de audio:
 *   AudioBufferSourceNode -> clipGain (GainNode)
 *     -> trackGain (GainNode) -> trackPanner (StereoPannerNode)
 *     -> masterGain (GainNode) -> AudioContext.destination
 *
 * Reglas importantes de Web Audio API aplicadas aquí:
 * - Existe un único AudioContext compartido por toda la aplicación.
 * - Se inicializa/reanuda tras interacción del usuario (política de autoplay).
 * - Cada AudioBufferSourceNode es de un solo uso y se desconecta en `onended`.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioEngineService implements OnDestroy {
  private audioContext: AudioContext | null = null;
  private masterGainNode: GainNode | null = null;
  private masterVolume = 0.8;

  private readonly trackBuses = new Map<string, TrackAudioBus>();
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private activePreviewSource: AudioBufferSourceNode | null = null;

  /**
   * Devuelve el único AudioContext de la app, creándolo de forma diferida si aún no existe.
   */
  getContext(): AudioContext {
    if (!this.audioContext) {
      const AudioCtxCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      if (!AudioCtxCtor) {
        throw new Error('Este navegador no soporta Web Audio API.');
      }

      this.audioContext = new AudioCtxCtor();
      this.masterGainNode = this.audioContext.createGain();
      this.masterGainNode.gain.value = clamp(this.masterVolume, 0, 1);
      this.masterGainNode.connect(this.audioContext.destination);
    }

    return this.audioContext;
  }

  /**
   * Garantiza que el AudioContext esté en estado 'running'.
   * Debe invocarse dentro de un evento iniciado por el usuario (ej. click en Play o Preview).
   */
  async ensureContextRunning(): Promise<AudioContext> {
    const ctx = this.getContext();
    if (ctx.state === 'suspended') {
      await ctx.resume();
    }
    return ctx;
  }

  /** Reloj de alta precisión en segundos del hardware de audio. */
  getCurrentTime(): number {
    return this.getContext().currentTime;
  }

  /** Actualiza el volumen maestro global del proyecto (rango 0..1). */
  setMasterVolume(volume: number): void {
    const safeVolume = clamp(volume, 0, 1);
    this.masterVolume = safeVolume;
    if (this.masterGainNode && this.audioContext) {
      this.masterGainNode.gain.setTargetAtTime(safeVolume, this.audioContext.currentTime, 0.01);
    }
  }

  /**
   * Sincroniza volumen, mute, solo y panorama estéreo de una pista con sus nodos Web Audio.
   */
  syncTrackMix(track: Track, hasAnySolo: boolean): void {
    const ctx = this.getContext();
    const bus = this.getOrCreateTrackBus(track.id);

    const isAudible = !track.muted && (!hasAnySolo || track.solo);
    const effectiveGain = isAudible ? clamp(track.volume, 0, 1) : 0;
    const safePan = clamp(track.pan, -1, 1);

    bus.gainNode.gain.setTargetAtTime(effectiveGain, ctx.currentTime, 0.01);
    bus.pannerNode.pan.setTargetAtTime(safePan, ctx.currentTime, 0.01);
  }

  /**
   * Sincroniza el estado de mezcla de todas las pistas del proyecto.
   */
  syncAllTracksMix(tracks: Track[]): void {
    const hasAnySolo = tracks.some((t) => t.solo);
    for (const track of tracks) {
      this.syncTrackMix(track, hasAnySolo);
    }
  }

  /**
   * Elimina y desconecta el bus de mezcla de una pista borrada.
   */
  removeTrackBus(trackId: string): void {
    const bus = this.trackBuses.get(trackId);
    if (!bus) return;
    bus.gainNode.disconnect();
    bus.pannerNode.disconnect();
    this.trackBuses.delete(trackId);
  }

  /**
   * Crea y programa un AudioBufferSourceNode de un solo uso con precisión de hardware.
   *
   * Nota técnica: Se usa `start(when, offsetSeconds)` combinado con `stop(when + durationSeconds)`
   * porque `stop()` opera siempre en tiempo real del AudioContext, evitando cualquier desajuste
   * cuando `playbackRate !== 1`.
   */
  scheduleClipPlayback(params: ScheduledClipPlaybackParams): AudioBufferSourceNode {
    const ctx = this.getContext();
    const trackBus = this.getOrCreateTrackBus(params.trackId);

    const source = ctx.createBufferSource();
    source.buffer = params.buffer;
    source.playbackRate.value = params.playbackRate;

    const clipGain = ctx.createGain();
    clipGain.gain.value = clamp(params.clipVolume, 0, 1);

    source.connect(clipGain);
    clipGain.connect(trackBus.gainNode);

    const safeWhen = Math.max(params.when, ctx.currentTime);
    const safeOffset = clamp(params.offsetSeconds, 0, params.buffer.duration);

    this.activeSources.add(source);
    source.onended = () => {
      this.activeSources.delete(source);
      try {
        source.disconnect();
        clipGain.disconnect();
      } catch {
        // El nodo ya estaba desconectado.
      }
    };

    source.start(safeWhen, safeOffset);

    if (params.durationSeconds > 0 && Number.isFinite(params.durationSeconds)) {
      source.stop(safeWhen + params.durationSeconds);
    }

    return source;
  }

  /**
   * Previsualiza un sample desde la biblioteca a su velocidad original (playbackRate = 1).
   * Detiene automáticamente la previsualización anterior para evitar acumulación de sonido.
   */
  async previewSample(buffer: AudioBuffer, volume = 0.85): Promise<void> {
    const ctx = await this.ensureContextRunning();
    this.stopPreview();

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = 1;

    const previewGain = ctx.createGain();
    previewGain.gain.value = clamp(volume, 0, 1);

    source.connect(previewGain);
    previewGain.connect(this.masterGainNode!);

    this.activePreviewSource = source;
    source.onended = () => {
      if (this.activePreviewSource === source) {
        this.activePreviewSource = null;
      }
      try {
        source.disconnect();
        previewGain.disconnect();
      } catch {
        // Ignorar si ya fue desconectado.
      }
    };

    source.start(ctx.currentTime);
  }

  /** Detiene la previsualización activa si existe. */
  stopPreview(): void {
    if (!this.activePreviewSource) return;
    try {
      this.activePreviewSource.stop();
      this.activePreviewSource.disconnect();
    } catch {
      // Ignorar si el nodo ya había finalizado.
    }
    this.activePreviewSource = null;
  }

  /** Detiene inmediatamente todos los clips activos o programados en la cola de Web Audio. */
  stopAllActiveSources(): void {
    for (const source of Array.from(this.activeSources)) {
      try {
        source.stop();
        source.disconnect();
      } catch {
        // Ignorar si el nodo ya había terminado.
      }
    }
    this.activeSources.clear();
  }

  ngOnDestroy(): void {
    this.stopPreview();
    this.stopAllActiveSources();
    for (const bus of this.trackBuses.values()) {
      bus.gainNode.disconnect();
      bus.pannerNode.disconnect();
    }
    this.trackBuses.clear();
    if (this.audioContext && this.audioContext.state !== 'closed') {
      void this.audioContext.close();
    }
  }

  private getOrCreateTrackBus(trackId: string): TrackAudioBus {
    const existing = this.trackBuses.get(trackId);
    if (existing) {
      return existing;
    }

    const ctx = this.getContext();
    const gainNode = ctx.createGain();
    const pannerNode = ctx.createStereoPanner();

    gainNode.connect(pannerNode);
    pannerNode.connect(this.masterGainNode!);

    const bus: TrackAudioBus = { gainNode, pannerNode };
    this.trackBuses.set(trackId, bus);
    return bus;
  }
}
