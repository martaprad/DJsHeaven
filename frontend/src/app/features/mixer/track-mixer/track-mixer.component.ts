import { Component, inject } from '@angular/core';
import { AudioEngineService } from '../../../core/audio/audio-engine.service';
import { SchedulerService } from '../../../core/audio/scheduler.service';
import { Track } from '../../../models';
import { ProjectService } from '../../project/project.service';

@Component({
  selector: 'app-track-mixer',
  standalone: true,
  templateUrl: './track-mixer.component.html',
  styleUrl: './track-mixer.component.css',
})
export class TrackMixerComponent {
  readonly projectService = inject(ProjectService);
  readonly scheduler = inject(SchedulerService);
  private readonly audioEngine = inject(AudioEngineService);

  onVolumeChange(track: Track, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.projectService.updateTrack(track.id, { volume: value });
    this.scheduler.syncMixToEngine();
  }

  onPanChange(track: Track, event: Event): void {
    const value = Number((event.target as HTMLInputElement).value);
    this.projectService.updateTrack(track.id, { pan: value });
    this.scheduler.syncMixToEngine();
  }

  onToggleMute(track: Track): void {
    this.projectService.toggleTrackMute(track.id);
    this.scheduler.syncMixToEngine();
  }

  onToggleSolo(track: Track): void {
    this.projectService.toggleTrackSolo(track.id);
    this.scheduler.syncMixToEngine();
  }

  onRemoveTrack(track: Track): void {
    this.projectService.removeTrack(track.id);
    this.audioEngine.removeTrackBus(track.id);
    this.scheduler.syncMixToEngine();
  }

  formatPan(pan: number): string {
    if (Math.abs(pan) < 0.05) return 'C';
    const pct = Math.round(Math.abs(pan) * 100);
    return pan < 0 ? `L${pct}` : `R${pct}`;
  }
}
