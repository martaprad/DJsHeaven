import { Component, Input, computed, inject, signal } from '@angular/core';
import {
  BarLayout,
  SUPPORTED_TIME_SIGNATURES,
} from '../../../core/audio/audio-math';
import { SchedulerService } from '../../../core/audio/scheduler.service';
import { AudioSample, PlacedClip, TimeSignature, Track } from '../../../models';
import { ProjectService } from '../../project/project.service';
import { SampleLibraryService } from '../../sample-library/sample-library.service';

export interface TimelineCell {
  key: string;
  barIndex: number;
  pulseIndex: number;
  startBeat: number;
  beatStep: number;
  isBarStart: boolean;
}

@Component({
  selector: 'app-timeline-grid',
  standalone: true,
  templateUrl: './timeline-grid.component.html',
  styleUrl: './timeline-grid.component.css',
})
export class TimelineGridComponent {
  readonly projectService = inject(ProjectService);
  readonly scheduler = inject(SchedulerService);
  readonly sampleLibrary = inject(SampleLibraryService);

  @Input() selectedSample: AudioSample | null = null;

  readonly supportedTimeSignatures = SUPPORTED_TIME_SIGNATURES;

  /** Estado interno del clip arrastrado (evita problemas con MIME types y dropEffect en Chrome/Edge). */
  readonly draggingClip = signal<{ sourceTrackId: string; clipId: string } | null>(null);
  /** Activado en el siguiente tick tras dragstart para que los clips no intercepten el drop. */
  readonly isClipPointerPassthrough = signal<boolean>(false);
  /** Celda iluminada actualmente como destino de soltado. */
  readonly dragOverTarget = signal<{ trackId: string; beat: number } | null>(null);

  readonly barLayouts = this.projectService.barLayouts;

  /** Lista plana de celdas temporales proporcionales a la duración en negras de cada compás. */
  readonly cells = computed<TimelineCell[]>(() => {
    const result: TimelineCell[] = [];
    for (const bar of this.barLayouts()) {
      for (let p = 0; p < bar.beatCount; p++) {
        const startBeat = Number((bar.startBeat + p * bar.beatStep).toFixed(4));
        result.push({
          key: `${bar.barIndex}-${p}`,
          barIndex: bar.barIndex,
          pulseIndex: p,
          startBeat,
          beatStep: bar.beatStep,
          isBarStart: p === 0,
        });
      }
    }
    return result;
  });

  /** Ancho mínimo dinámico en píxeles para habilitar scroll horizontal fluido al añadir compases. */
  readonly timelineWidthPx = computed(() => {
    const beats = Math.max(16, this.projectService.totalBeats());
    return Math.round(155 + beats * 48);
  });

  readonly playheadPercent = computed(() => {
    const total = this.projectService.totalBeats();
    if (total <= 0) return 0;
    return (this.scheduler.currentBeat() / total) * 100;
  });

  readonly activeSignaturesLabel = computed(() => {
    const unique = new Set(
      this.barLayouts().map((b) => `${b.timeSignature[0]}/${b.timeSignature[1]}`)
    );
    return Array.from(unique).join(' + ');
  });

  formatTimeSignature(ts: TimeSignature): string {
    return `${ts[0]}/${ts[1]}`;
  }

  onBarTimeSignatureChange(bar: BarLayout, event: Event): void {
    event.stopPropagation();
    const raw = (event.target as HTMLSelectElement).value;
    const [numStr, denStr] = raw.split('/');
    const num = Number(numStr);
    const den = Number(denStr);
    if (Number.isFinite(num) && Number.isFinite(den) && num > 0 && den > 0) {
      this.projectService.setBarTimeSignature(bar.barIndex, [num, den]);
    }
  }

  onAddBar(): void {
    this.projectService.addBar();
  }

  selectTrack(trackId: string): void {
    this.projectService.selectedTrackId.set(trackId);
  }

  isClipSelected(trackId: string, clipId: string): boolean {
    const ref = this.projectService.selectedClipRef();
    return ref?.trackId === trackId && ref?.clipId === clipId;
  }

  isDropTarget(trackId: string, beat: number): boolean {
    const target = this.dragOverTarget();
    return target?.trackId === trackId && Math.abs(target.beat - beat) < 1e-4;
  }

  getSampleName(sampleId: string): string {
    return this.sampleLibrary.getSampleById(sampleId)?.name ?? sampleId;
  }

  getClipLeftPercent(clip: PlacedClip): number {
    return (clip.startBeat / this.projectService.totalBeats()) * 100;
  }

  getClipWidthPercent(clip: PlacedClip): number {
    const total = this.projectService.totalBeats();
    const visibleBeats = Math.min(clip.durationBeats, Math.max(0.5, total - clip.startBeat));
    return (visibleBeats / total) * 100;
  }

  onCellClick(track: Track, startBeat: number): void {
    this.projectService.selectedTrackId.set(track.id);
    if (!this.selectedSample) return;
    const added = this.projectService.addClip(track.id, this.selectedSample, startBeat);
    if (added) {
      this.projectService.selectClip(track.id, added.id);
    }
  }

  onClipClick(trackId: string, clip: PlacedClip, event: MouseEvent): void {
    event.stopPropagation();
    this.projectService.selectClip(trackId, clip.id);
  }

  onDragOver(event: DragEvent, track: Track, startBeat: number): void {
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = this.draggingClip() ? 'move' : 'copy';
    }
    const current = this.dragOverTarget();
    if (!current || current.trackId !== track.id || Math.abs(current.beat - startBeat) > 1e-4) {
      this.dragOverTarget.set({ trackId: track.id, beat: startBeat });
    }
  }

  onTimelineDragLeave(event: DragEvent): void {
    const currentTarget = event.currentTarget as HTMLElement | null;
    const related = event.relatedTarget as Node | null;
    if (currentTarget && related && currentTarget.contains(related)) {
      return;
    }
    this.dragOverTarget.set(null);
  }

  onCellDrop(event: DragEvent, track: Track, startBeat: number): void {
    event.preventDefault();
    this.dragOverTarget.set(null);

    const activeClipDrag = this.draggingClip();
    if (activeClipDrag) {
      this.projectService.moveClip(
        activeClipDrag.sourceTrackId,
        activeClipDrag.clipId,
        track.id,
        startBeat
      );
      this.endClipDrag();
      return;
    }

    const movedClipData = event.dataTransfer?.getData('application/x-djsheaven-clip');
    if (movedClipData) {
      try {
        const { sourceTrackId, clipId } = JSON.parse(movedClipData) as {
          sourceTrackId: string;
          clipId: string;
        };
        this.projectService.moveClip(sourceTrackId, clipId, track.id, startBeat);
      } catch {
        // Ignorar payload inválido
      }
      this.endClipDrag();
      return;
    }

    const sampleId =
      event.dataTransfer?.getData('application/x-djsheaven-sample') ||
      event.dataTransfer?.getData('text/plain');
    if (!sampleId) return;

    const sample = this.sampleLibrary.getSampleById(sampleId);
    if (!sample) return;

    this.projectService.selectedTrackId.set(track.id);
    const added = this.projectService.addClip(track.id, sample, startBeat);
    if (added) {
      this.projectService.selectClip(track.id, added.id);
    }
  }

  onClipDragStart(event: DragEvent, trackId: string, clip: PlacedClip): void {
    event.stopPropagation();
    this.draggingClip.set({ sourceTrackId: trackId, clipId: clip.id });
    this.projectService.selectClip(trackId, clip.id);

    if (event.dataTransfer) {
      event.dataTransfer.setData(
        'application/x-djsheaven-clip',
        JSON.stringify({ sourceTrackId: trackId, clipId: clip.id })
      );
      event.dataTransfer.setData('text/plain', clip.id);
      event.dataTransfer.effectAllowed = 'move';
    }

    setTimeout(() => {
      if (this.draggingClip()?.clipId === clip.id) {
        this.isClipPointerPassthrough.set(true);
      }
    }, 0);
  }

  endClipDrag(): void {
    this.draggingClip.set(null);
    this.isClipPointerPassthrough.set(false);
    this.dragOverTarget.set(null);
  }

  toggleClipMute(trackId: string, clip: PlacedClip, event: MouseEvent): void {
    event.stopPropagation();
    this.projectService.updateClip(trackId, clip.id, { muted: !clip.muted });
  }

  removeClip(trackId: string, clipId: string, event: MouseEvent): void {
    event.stopPropagation();
    this.projectService.removeClip(trackId, clipId);
  }

  onTrackNameChange(track: Track, event: Event): void {
    const input = event.target as HTMLInputElement;
    const trimmed = input.value.trim();
    if (!trimmed) {
      input.value = track.name;
      return;
    }
    this.projectService.updateTrack(track.id, { name: trimmed });
  }

  onTrackNameKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      (event.target as HTMLInputElement).blur();
    }
  }

  onAddTrack(): void {
    const palette = ['#f97316', '#eab308', '#0ea5e9', '#ec4899', '#8b5cf6', '#10b981'];
    const count = this.projectService.tracks().length;
    const color = palette[count % palette.length];
    const track = this.projectService.addTrack(`Track ${count + 1}`, color);
    this.projectService.selectedTrackId.set(track.id);
    this.scheduler.syncMixToEngine();

    // Enfoca y selecciona automáticamente el nombre de la nueva pista para editarlo al instante
    setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>(
        `input[data-track-name-id="${track.id}"]`
      );
      input?.focus();
      input?.select();
    }, 0);
  }
}
