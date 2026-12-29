import { Injectable, computed, signal } from '@angular/core';
import { clamp, getProjectBarLayouts, getTotalBeats } from '../../core/audio/audio-math';
import { AudioSample, PlacedClip, SongProject, TimeSignature, Track } from '../../models';

export const MIN_BPM = 60;
export const MAX_BPM = 200;
export const MIN_BARS = 2;
export const MAX_BARS = 32;

const DEFAULT_TRACK_DEFINITIONS: readonly { name: string; color: string }[] = [
  { name: 'Drums', color: '#f97316' },
  { name: 'Percussion', color: '#eab308' },
  { name: 'Bass', color: '#0ea5e9' },
  { name: 'Synth Lead', color: '#ec4899' },
  { name: 'Keys / Chords', color: '#8b5cf6' },
  { name: 'Vocals', color: '#10b981' },
  { name: 'Guitar / Strings', color: '#f59e0b' },
  { name: 'FX & Live', color: '#64748b' },
];

function generateUniqueId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Servicio de estado del proyecto musical actual.
 *
 * Responsabilidades:
 * - Crear y gestionar SongProject, sus pistas (Track) y clips colocados (PlacedClip).
 * - Generar identificadores únicos aunque el proyecto no se haya persistido en BD.
 * - Mantener la posición y duración musical en beats.
 * - Desacoplar la gestión de proyectos de cualquier base de datos concreta (listo para Fase 2).
 */
export interface SelectedClipRef {
  trackId: string;
  clipId: string;
}

@Injectable({
  providedIn: 'root',
})
export class ProjectService {
  private readonly projectSignal = signal<SongProject>(this.buildDefaultProject());
  readonly selectedTrackId = signal<string | null>(null);
  readonly selectedClipRef = signal<SelectedClipRef | null>(null);

  readonly project = this.projectSignal.asReadonly();
  readonly tracks = computed(() => this.projectSignal().tracks);
  readonly bpm = computed(() => this.projectSignal().bpm);
  readonly totalBars = computed(() => this.projectSignal().totalBars);
  readonly barLayouts = computed(() => {
    const p = this.projectSignal();
    return getProjectBarLayouts(p.totalBars, p.timeSignature, p.barTimeSignatures);
  });
  readonly totalBeats = computed(() => {
    const p = this.projectSignal();
    return getTotalBeats(p.totalBars, p.timeSignature, p.barTimeSignatures);
  });
  readonly masterVolume = computed(() => this.projectSignal().masterVolume);

  /** Resuelve la pista y el clip actualmente seleccionados para el Mini DJ Deck / Inspector. */
  readonly selectedClipContext = computed(() => {
    const ref = this.selectedClipRef();
    if (!ref) return null;
    const track = this.projectSignal().tracks.find((t) => t.id === ref.trackId);
    if (!track) return null;
    const clip = track.clips.find((c) => c.id === ref.clipId);
    if (!clip) return null;
    return { track, clip };
  });

  constructor() {
    const firstTrack = this.projectSignal().tracks[0];
    if (firstTrack) {
      this.selectedTrackId.set(firstTrack.id);
    }
  }

  /** Crea y activa un nuevo proyecto vacío con 8 pistas estándar 4/4. */
  createNewProject(name = 'Mi Proyecto Y2K', bpm = 120, totalBars = 8): SongProject {
    const next = this.buildDefaultProject(name, bpm, totalBars);
    this.projectSignal.set(next);
    this.selectedTrackId.set(next.tracks[0]?.id ?? null);
    this.selectedClipRef.set(null);
    return next;
  }

  /** Carga un proyecto completo (ej. desde JSON o API backend PostgreSQL). */
  loadProject(project: SongProject): void {
    this.projectSignal.set(structuredClone(project));
    this.selectedTrackId.set(project.tracks[0]?.id ?? null);
    this.selectedClipRef.set(null);
  }

  /** Actualiza los metadatos de persistencia (id/fechas) tras guardar en PostgreSQL. */
  setPersistenceMetadata(id: string | undefined, createdAt?: string, updatedAt?: string): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      id,
      createdAt: createdAt ?? proj.createdAt,
      updatedAt: updatedAt ?? proj.updatedAt,
    }));
  }

  /** Selecciona (o deselecciona) un clip concreto en la línea temporal. */
  selectClip(trackId: string, clipId: string): void {
    this.selectedTrackId.set(trackId);
    this.selectedClipRef.set({ trackId, clipId });
  }

  clearSelectedClip(): void {
    this.selectedClipRef.set(null);
  }

  /** Actualiza el nombre del proyecto. */
  setProjectName(name: string): void {
    const trimmed = name.trim() || 'Sin título';
    this.projectSignal.update((proj) => ({
      ...proj,
      name: trimmed,
      updatedAt: new Date().toISOString(),
    }));
  }

  /** Actualiza el tempo global en BPM dentro del rango seguro [MIN_BPM, MAX_BPM]. */
  setBpm(bpm: number): number {
    if (!Number.isFinite(bpm) || bpm <= 0) {
      return this.projectSignal().bpm;
    }
    const safeBpm = Math.round(clamp(bpm, MIN_BPM, MAX_BPM));
    this.projectSignal.update((proj) => ({
      ...proj,
      bpm: safeBpm,
      updatedAt: new Date().toISOString(),
    }));
    return safeBpm;
  }

  /** Actualiza el compás musical por defecto del proyecto. */
  setTimeSignature(timeSignature: TimeSignature): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      timeSignature,
      updatedAt: new Date().toISOString(),
    }));
  }

  /**
   * Asigna un compás específico a una barra concreta (0-based), permitiendo combinar
   * múltiples compases (ej. 4/4, 3/4, 2/4, 5/4, 6/8) dentro de la misma línea temporal.
   */
  setBarTimeSignature(barIndex: number, timeSignature: TimeSignature): void {
    this.projectSignal.update((proj) => {
      if (barIndex < 0 || barIndex >= proj.totalBars) return proj;
      const nextList: TimeSignature[] = Array.from(
        { length: proj.totalBars },
        (_, idx) => proj.barTimeSignatures?.[idx] ?? proj.timeSignature
      );
      nextList[barIndex] = [timeSignature[0], timeSignature[1]];
      return {
        ...proj,
        barTimeSignatures: nextList,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  /** Añade un nuevo compás al final de la línea temporal con el compás indicado. */
  addBar(timeSignature?: TimeSignature): void {
    this.projectSignal.update((proj) => {
      if (proj.totalBars >= MAX_BARS) return proj;
      const nextTotal = proj.totalBars + 1;
      const nextTs = timeSignature ?? proj.timeSignature;
      const nextList: TimeSignature[] = Array.from(
        { length: proj.totalBars },
        (_, idx) => proj.barTimeSignatures?.[idx] ?? proj.timeSignature
      );
      nextList.push([nextTs[0], nextTs[1]]);
      return {
        ...proj,
        totalBars: nextTotal,
        barTimeSignatures: nextList,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  /** Actualiza la duración total del bucle en compases (bars). */
  setTotalBars(totalBars: number): void {
    if (!Number.isFinite(totalBars)) return;
    const safeBars = Math.round(clamp(totalBars, MIN_BARS, MAX_BARS));
    this.projectSignal.update((proj) => {
      const nextBarTs = proj.barTimeSignatures
        ? Array.from(
            { length: safeBars },
            (_, idx) => proj.barTimeSignatures?.[idx] ?? proj.timeSignature
          )
        : undefined;
      return {
        ...proj,
        totalBars: safeBars,
        barTimeSignatures: nextBarTs,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  /** Actualiza el volumen maestro del proyecto (0..1). */
  setMasterVolume(volume: number): void {
    const safeVol = clamp(volume, 0, 1);
    this.projectSignal.update((proj) => ({
      ...proj,
      masterVolume: safeVol,
      updatedAt: new Date().toISOString(),
    }));
  }

  /** Añade una nueva pista al proyecto con identificador único. */
  addTrack(name: string, color = '#f97316'): Track {
    const newTrack: Track = {
      id: generateUniqueId('track'),
      name: name.trim() || `Track ${this.projectSignal().tracks.length + 1}`,
      color,
      volume: 0.85,
      pan: 0,
      muted: false,
      solo: false,
      clips: [],
    };

    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: [...proj.tracks, newTrack],
      updatedAt: new Date().toISOString(),
    }));

    return newTrack;
  }

  /** Elimina una pista por ID. */
  removeTrack(trackId: string): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.filter((track) => track.id !== trackId),
      updatedAt: new Date().toISOString(),
    }));

    if (this.selectedTrackId() === trackId) {
      this.selectedTrackId.set(this.projectSignal().tracks[0]?.id ?? null);
    }
    if (this.selectedClipRef()?.trackId === trackId) {
      this.selectedClipRef.set(null);
    }
  }

  /** Actualiza propiedades de mezcla o nombre de una pista. */
  updateTrack(
    trackId: string,
    patch: Partial<Pick<Track, 'name' | 'color' | 'volume' | 'pan' | 'muted' | 'solo'>>
  ): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => {
        if (track.id !== trackId) return track;
        const safeName =
          patch.name !== undefined ? patch.name.trim() || track.name : track.name;
        return {
          ...track,
          ...patch,
          name: safeName,
          volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : track.volume,
          pan: patch.pan !== undefined ? clamp(patch.pan, -1, 1) : track.pan,
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  }

  toggleTrackMute(trackId: string): void {
    const track = this.projectSignal().tracks.find((t) => t.id === trackId);
    if (!track) return;
    this.updateTrack(trackId, { muted: !track.muted });
  }

  toggleTrackSolo(trackId: string): void {
    const track = this.projectSignal().tracks.find((t) => t.id === trackId);
    if (!track) return;
    this.updateTrack(trackId, { solo: !track.solo });
  }

  /**
   * Añade un PlacedClip a la pista indicada.
   * Si ya existe otro clip en exactamente el mismo `startBeat` de la misma pista, lo reemplaza
   * para evitar solapamientos accidentales.
   */
  addClip(
    trackId: string,
    sample: AudioSample,
    startBeat: number,
    customDurationBeats?: number
  ): PlacedClip | null {
    if (!Number.isFinite(startBeat) || startBeat < 0) {
      return null;
    }

    const durationBeats =
      customDurationBeats && customDurationBeats > 0
        ? customDurationBeats
        : sample.type === 'loop'
          ? sample.beats
          : Math.max(1, Math.ceil(sample.duration / (60 / this.projectSignal().bpm)));

    const newClip: PlacedClip = {
      id: generateUniqueId('clip'),
      sampleId: sample.id,
      startBeat,
      durationBeats,
      volume: 1,
      muted: false,
      playbackRateMultiplier: 1,
    };

    let added = false;
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => {
        if (track.id !== trackId) return track;
        added = true;
        const withoutExactOverlap = track.clips.filter((c) => c.startBeat !== startBeat);
        const sortedClips = [...withoutExactOverlap, newClip].sort(
          (a, b) => a.startBeat - b.startBeat
        );
        return { ...track, clips: sortedClips };
      }),
      updatedAt: new Date().toISOString(),
    }));

    return added ? newClip : null;
  }

  /** Elimina un clip concreto de su pista. */
  removeClip(trackId: string, clipId: string): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => {
        if (track.id !== trackId) return track;
        return {
          ...track,
          clips: track.clips.filter((clip) => clip.id !== clipId),
        };
      }),
      updatedAt: new Date().toISOString(),
    }));

    if (this.selectedClipRef()?.clipId === clipId) {
      this.selectedClipRef.set(null);
    }
  }

  /** Mueve un clip a una nueva posición (beat) y/o a otra pista. */
  moveClip(
    sourceTrackId: string,
    clipId: string,
    targetTrackId: string,
    newStartBeat: number
  ): void {
    if (!Number.isFinite(newStartBeat) || newStartBeat < 0) return;

    const sourceTrack = this.projectSignal().tracks.find((t) => t.id === sourceTrackId);
    const clip = sourceTrack?.clips.find((c) => c.id === clipId);
    if (!clip) return;

    const maxStartBeat = Math.max(0, this.totalBeats() - 0.5);
    const clampedStartBeat = clamp(newStartBeat, 0, maxStartBeat);
    const movedClip: PlacedClip = { ...clip, startBeat: clampedStartBeat };

    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => {
        let clips = track.clips;
        if (track.id === sourceTrackId) {
          clips = clips.filter((c) => c.id !== clipId);
        }
        if (track.id === targetTrackId) {
          clips = [...clips.filter((c) => c.startBeat !== clampedStartBeat), movedClip].sort(
            (a, b) => a.startBeat - b.startBeat
          );
        }
        return { ...track, clips };
      }),
      updatedAt: new Date().toISOString(),
    }));

    this.selectedTrackId.set(targetTrackId);
    if (this.selectedClipRef()?.clipId === clipId) {
      this.selectedClipRef.set({ trackId: targetTrackId, clipId });
    }
  }

  /** Modifica propiedades de un clip (volumen, mute, duración, beat de inicio o velocidad). */
  updateClip(
    trackId: string,
    clipId: string,
    patch: Partial<
      Pick<
        PlacedClip,
        'volume' | 'muted' | 'durationBeats' | 'startBeat' | 'playbackRateMultiplier'
      >
    >
  ): void {
    const totalBeats = this.totalBeats();
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => {
        if (track.id !== trackId) return track;
        const updatedClips = track.clips
          .map((clip) => {
            if (clip.id !== clipId) return clip;
            const nextStart =
              patch.startBeat !== undefined
                ? clamp(patch.startBeat, 0, Math.max(0, totalBeats - 0.5))
                : clip.startBeat;
            const nextDuration =
              patch.durationBeats !== undefined
                ? clamp(patch.durationBeats, 0.5, totalBeats)
                : clip.durationBeats;
            const nextMultiplier =
              patch.playbackRateMultiplier !== undefined
                ? clamp(patch.playbackRateMultiplier, 0.25, 4)
                : clip.playbackRateMultiplier;

            return {
              ...clip,
              ...patch,
              startBeat: nextStart,
              durationBeats: nextDuration,
              playbackRateMultiplier: nextMultiplier,
              volume: patch.volume !== undefined ? clamp(patch.volume, 0, 1) : clip.volume,
            };
          })
          .sort((a, b) => a.startBeat - b.startBeat);

        return {
          ...track,
          clips: updatedClips,
        };
      }),
      updatedAt: new Date().toISOString(),
    }));
  }

  /** Limpia todos los clips manteniendo las pistas y ajustes actuales. */
  clearAllClips(): void {
    this.projectSignal.update((proj) => ({
      ...proj,
      tracks: proj.tracks.map((track) => ({ ...track, clips: [] })),
      updatedAt: new Date().toISOString(),
    }));
    this.selectedClipRef.set(null);
  }

  /** Devuelve los IDs únicos de samples referenciados por todos los clips del proyecto. */
  getReferencedSampleIds(): string[] {
    const ids = new Set<string>();
    for (const track of this.projectSignal().tracks) {
      for (const clip of track.clips) {
        ids.add(clip.sampleId);
      }
    }
    return Array.from(ids);
  }

  /** Serializa el proyecto actual a JSON (preparado para exportación o persistencia futura). */
  exportProjectJson(): string {
    return JSON.stringify(this.projectSignal(), null, 2);
  }

  /** Carga una plantilla demo de 4 compases sincronizados si los samples existen en el catálogo. */
  loadDemoArrangement(samples: AudioSample[]): void {
    const byId = new Map(samples.map((s) => [s.id, s]));
    const project = this.createNewProject('Eurodance Y2K Demo', 128, 4);

    const drum = byId.get('drums-euro-kick-120');
    const shaker = byId.get('percussion-shaker-120');
    const bass = byId.get('bass-octave-pulse-120');
    const arp = byId.get('synth-supersaw-arp-120');
    const piano = byId.get('keys-house-piano-120');
    const riser = byId.get('fx-riser-sweep-120');

    const [tDrums, tPerc, tBass, tSynth, tKeys, , , tFx] = project.tracks;

    if (drum && tDrums) {
      for (const beat of [0, 4, 8, 12]) this.addClip(tDrums.id, drum, beat);
    }
    if (shaker && tPerc) {
      for (const beat of [4, 8, 12]) this.addClip(tPerc.id, shaker, beat);
    }
    if (bass && tBass) {
      for (const beat of [0, 4, 8, 12]) this.addClip(tBass.id, bass, beat);
    }
    if (arp && tSynth) {
      for (const beat of [0, 4, 8, 12]) this.addClip(tSynth.id, arp, beat);
    }
    if (piano && tKeys) {
      this.addClip(tKeys.id, piano, 0);
      this.addClip(tKeys.id, piano, 8);
    }
    if (riser && tFx) {
      this.addClip(tFx.id, riser, 12);
    }
  }

  private buildDefaultProject(name = 'Mi Proyecto Y2K', bpm = 120, totalBars = 8): SongProject {
    const now = new Date().toISOString();
    return {
      name,
      description: 'Composición creada en DJsHeaven',
      bpm,
      timeSignature: [4, 4],
      totalBars,
      masterVolume: 0.8,
      createdAt: now,
      updatedAt: now,
      tracks: DEFAULT_TRACK_DEFINITIONS.map((def) => ({
        id: generateUniqueId('track'),
        name: def.name,
        color: def.color,
        volume: 0.85,
        pan: 0,
        muted: false,
        solo: false,
        clips: [],
      })),
    };
  }
}
