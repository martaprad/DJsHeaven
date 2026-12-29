import { Injectable, inject, signal } from '@angular/core';
import { ProjectService } from '../../features/project/project.service';
import { SampleLibraryService } from '../../features/sample-library/sample-library.service';
import { AudioSample, SongProject } from '../../models';
import { AudioCacheService } from './audio-cache.service';
import { AudioLoaderService } from './audio-loader.service';
import { beatsToSeconds, clamp, getClipStartTime, getTotalBeats } from './audio-math';
import { computeClipPlaybackTiming } from './scheduler.service';

/**
 * Codifica un AudioBuffer (mono o estéreo) en un archivo WAV PCM de 16 bits estándar
 * (cabecera RIFF/WAVE de 44 bytes + muestras intercaladas).
 *
 * Función pura sin dependencias externas: la opción más óptima y sin pérdida de calidad
 * usando Web Audio API nativo en el navegador.
 */
export function encodeAudioBufferToWav(buffer: AudioBuffer): ArrayBuffer {
  const numChannels = Math.min(2, Math.max(1, buffer.numberOfChannels));
  const sampleRate = buffer.sampleRate;
  const numFrames = buffer.length;
  const bytesPerSample = 2; // 16-bit PCM
  const blockAlign = numChannels * bytesPerSample;
  const dataByteLength = numFrames * blockAlign;

  const arrayBuffer = new ArrayBuffer(44 + dataByteLength);
  const view = new DataView(arrayBuffer);

  writeAscii(view, 0, 'RIFF');
  view.setUint32(4, 36 + dataByteLength, true);
  writeAscii(view, 8, 'WAVE');
  writeAscii(view, 12, 'fmt ');
  view.setUint32(16, 16, true); // Tamaño del subchunk PCM
  view.setUint16(20, 1, true); // Formato PCM sin compresión
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true); // ByteRate
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // Bits por muestra
  writeAscii(view, 36, 'data');
  view.setUint32(40, dataByteLength, true);

  const channels: Float32Array[] = [];
  for (let ch = 0; ch < numChannels; ch++) {
    channels.push(buffer.getChannelData(ch));
  }

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch][i], -1, 1);
      const int16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
      view.setInt16(offset, int16, true);
      offset += 2;
    }
  }

  return arrayBuffer;
}

function writeAscii(view: DataView, offset: number, text: string): void {
  for (let i = 0; i < text.length; i++) {
    view.setUint8(offset + i, text.charCodeAt(i));
  }
}

function sanitizeFileName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\-_]+/gi, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'djsheaven-mix';
}

/**
 * Servicio de renderizado offline y exportación a WAV mediante OfflineAudioContext.
 *
 * Reproduce exactamente el mismo grafo de mezcla que AudioEngineService
 * (clipVolume -> trackVolume/Mute/Solo -> trackPan -> masterVolume) más rápido que
 * tiempo real y genera un archivo `.wav` descargable sin dependencias externas.
 */
@Injectable({
  providedIn: 'root',
})
export class AudioExportService {
  private readonly projectService = inject(ProjectService);
  private readonly sampleLibrary = inject(SampleLibraryService);
  private readonly audioLoader = inject(AudioLoaderService);
  private readonly audioCache = inject(AudioCacheService);

  private readonly isExportingSignal = signal<boolean>(false);
  private readonly exportErrorSignal = signal<string | null>(null);

  readonly isExporting = this.isExportingSignal.asReadonly();
  readonly exportError = this.exportErrorSignal.asReadonly();

  /**
   * Renderiza la mezcla completa del proyecto en un AudioBuffer estéreo a 44.1 kHz.
   */
  async renderProjectToAudioBuffer(
    project: SongProject = this.projectService.project(),
    sampleRate = 44100
  ): Promise<AudioBuffer> {
    const totalBeats = getTotalBeats(
      project.totalBars,
      project.timeSignature,
      project.barTimeSignatures
    );
    const totalSeconds = beatsToSeconds(totalBeats, project.bpm);
    const frameCount = Math.max(1, Math.ceil(totalSeconds * sampleRate));

    const OfflineCtxCtor =
      window.OfflineAudioContext ||
      (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
        .webkitOfflineAudioContext;

    if (!OfflineCtxCtor) {
      throw new Error('Este navegador no soporta OfflineAudioContext para exportar WAV.');
    }

    const offlineCtx = new OfflineCtxCtor(2, frameCount, sampleRate);

    // Precargamos los samples referenciados (reutilizando caché si ya estaban decodificados).
    const samplesToLoad = this.resolveSamplesForProject(project);
    if (samplesToLoad.length > 0) {
      await this.audioLoader.preloadSamples(samplesToLoad, offlineCtx);
    }

    const masterGain = offlineCtx.createGain();
    masterGain.gain.value = clamp(project.masterVolume, 0, 1);
    masterGain.connect(offlineCtx.destination);

    const hasAnySolo = project.tracks.some((t) => t.solo);

    for (const track of project.tracks) {
      const isAudible = !track.muted && (!hasAnySolo || track.solo);
      if (!isAudible || track.clips.length === 0) continue;

      const trackGain = offlineCtx.createGain();
      trackGain.gain.value = clamp(track.volume, 0, 1);

      const trackPanner = offlineCtx.createStereoPanner();
      trackPanner.pan.value = clamp(track.pan, -1, 1);

      trackGain.connect(trackPanner);
      trackPanner.connect(masterGain);

      for (const clip of track.clips) {
        if (clip.muted) continue;

        const sample = this.sampleLibrary.getSampleById(clip.sampleId);
        const buffer = sample ? this.audioCache.get(sample.id) : undefined;
        if (!sample || !buffer) continue;

        const when = getClipStartTime(clip.startBeat, project.bpm);
        if (when >= totalSeconds) continue;

        const timing = computeClipPlaybackTiming(clip, sample, project.bpm, buffer.duration);
        const stopAt = Math.min(totalSeconds, when + timing.effectivePlayDurationSeconds);
        if (stopAt <= when) continue;

        const source = offlineCtx.createBufferSource();
        source.buffer = buffer;
        source.playbackRate.value = timing.playbackRate;

        const clipGain = offlineCtx.createGain();
        clipGain.gain.value = clamp(clip.volume, 0, 1);

        source.connect(clipGain);
        clipGain.connect(trackGain);

        source.start(when, 0);
        source.stop(stopAt);
      }
    }

    return offlineCtx.startRendering();
  }

  /**
   * Renderiza el proyecto actual y descarga el archivo `.wav` resultante en el navegador.
   */
  async exportProjectAsWav(): Promise<void> {
    if (this.isExportingSignal()) return;

    this.exportErrorSignal.set(null);
    this.isExportingSignal.set(true);

    try {
      const project = this.projectService.project();
      const rendered = await this.renderProjectToAudioBuffer(project);
      const wavArrayBuffer = encodeAudioBufferToWav(rendered);
      const blob = new Blob([wavArrayBuffer], { type: 'audio/wav' });

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${sanitizeFileName(project.name)}.wav`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      this.exportErrorSignal.set(`Error al exportar WAV: ${message}`);
    } finally {
      this.isExportingSignal.set(false);
    }
  }

  private resolveSamplesForProject(project: SongProject): AudioSample[] {
    const ids = new Set<string>();
    for (const track of project.tracks) {
      for (const clip of track.clips) {
        ids.add(clip.sampleId);
      }
    }
    const resolved: AudioSample[] = [];
    for (const id of ids) {
      const sample = this.sampleLibrary.getSampleById(id);
      if (sample) resolved.push(sample);
    }
    return resolved;
  }
}
