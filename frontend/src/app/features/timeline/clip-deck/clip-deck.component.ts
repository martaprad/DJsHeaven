import { Component, computed, inject } from '@angular/core';
import {
  SchedulerService,
  computeClipPlaybackTiming,
} from '../../../core/audio/scheduler.service';
import { ProjectService } from '../../project/project.service';
import { SampleLibraryService } from '../../sample-library/sample-library.service';

@Component({
  selector: 'app-clip-deck',
  standalone: true,
  templateUrl: './clip-deck.component.html',
  styleUrl: './clip-deck.component.css',
})
export class ClipDeckComponent {
  readonly projectService = inject(ProjectService);
  readonly sampleLibrary = inject(SampleLibraryService);
  readonly scheduler = inject(SchedulerService);

  readonly durationPresets = [1, 2, 4, 8];
  readonly speedPresets = [0.5, 1, 1.5, 2];

  readonly selectedContext = this.projectService.selectedClipContext;

  readonly selectedSample = computed(() => {
    const ctx = this.selectedContext();
    if (!ctx) return null;
    return this.sampleLibrary.getSampleById(ctx.clip.sampleId) ?? null;
  });

  readonly timingSummary = computed(() => {
    const ctx = this.selectedContext();
    const sample = this.selectedSample();
    if (!ctx || !sample) return null;
    return computeClipPlaybackTiming(ctx.clip, sample, this.projectService.bpm());
  });

  readonly isSpinning = computed(() => this.scheduler.playbackState() === 'playing');

  /** Duración de una vuelta del plato en segundos, proporcional al playbackRate del clip. */
  readonly spinDurationSeconds = computed(() => {
    const rate = this.timingSummary()?.playbackRate ?? 1;
    const clampedRate = Math.max(0.25, Math.min(4, rate));
    return (1.8 / clampedRate).toFixed(2) + 's';
  });

  readonly clipMultiplier = computed(
    () => this.selectedContext()?.clip.playbackRateMultiplier ?? 1
  );

  onStartBeatChange(value: number): void {
    const ctx = this.selectedContext();
    if (!ctx || !Number.isFinite(value)) return;
    this.projectService.updateClip(ctx.track.id, ctx.clip.id, { startBeat: value });
  }

  onStartBeatInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.onStartBeatChange(val);
  }

  nudgeStartBeat(delta: number): void {
    const ctx = this.selectedContext();
    if (!ctx) return;
    this.onStartBeatChange(ctx.clip.startBeat + delta);
  }

  onTargetTrackChange(event: Event): void {
    const ctx = this.selectedContext();
    if (!ctx) return;
    const targetTrackId = (event.target as HTMLSelectElement).value;
    if (targetTrackId && targetTrackId !== ctx.track.id) {
      this.projectService.moveClip(ctx.track.id, ctx.clip.id, targetTrackId, ctx.clip.startBeat);
    }
  }

  onDurationChange(beats: number): void {
    const ctx = this.selectedContext();
    if (!ctx || !Number.isFinite(beats)) return;
    this.projectService.updateClip(ctx.track.id, ctx.clip.id, { durationBeats: beats });
  }

  onDurationInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.onDurationChange(val);
  }

  onSpeedChange(multiplier: number): void {
    const ctx = this.selectedContext();
    if (!ctx || !Number.isFinite(multiplier)) return;
    this.projectService.updateClip(ctx.track.id, ctx.clip.id, {
      playbackRateMultiplier: Number(multiplier.toFixed(2)),
    });
  }

  onSpeedInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    this.onSpeedChange(val);
  }

  onVolumeInput(event: Event): void {
    const ctx = this.selectedContext();
    if (!ctx) return;
    const val = Number((event.target as HTMLInputElement).value);
    this.projectService.updateClip(ctx.track.id, ctx.clip.id, { volume: val });
  }

  onToggleMute(): void {
    const ctx = this.selectedContext();
    if (!ctx) return;
    this.projectService.updateClip(ctx.track.id, ctx.clip.id, { muted: !ctx.clip.muted });
  }

  onDuplicateClip(): void {
    const ctx = this.selectedContext();
    const sample = this.selectedSample();
    if (!ctx || !sample) return;
    const nextBeat = ctx.clip.startBeat + ctx.clip.durationBeats;
    if (nextBeat >= this.projectService.totalBeats()) return;
    const created = this.projectService.addClip(
      ctx.track.id,
      sample,
      nextBeat,
      ctx.clip.durationBeats
    );
    if (created) {
      this.projectService.updateClip(ctx.track.id, created.id, {
        volume: ctx.clip.volume,
        playbackRateMultiplier: ctx.clip.playbackRateMultiplier ?? 1,
      });
      this.projectService.selectClip(ctx.track.id, created.id);
    }
  }

  onPreviewSelected(): void {
    const sample = this.selectedSample();
    if (!sample) return;
    void this.scheduler.previewLibrarySample(sample);
  }

  onDeleteClip(): void {
    const ctx = this.selectedContext();
    if (!ctx) return;
    this.projectService.removeClip(ctx.track.id, ctx.clip.id);
  }
}
