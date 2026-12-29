import { Component, computed, inject, signal } from '@angular/core';
import { AudioExportService } from '../../../core/audio/audio-export.service';
import { getPositionAtBeat } from '../../../core/audio/audio-math';
import { SchedulerService } from '../../../core/audio/scheduler.service';
import { AuthService } from '../../auth/auth.service';
import { AuthSongsModalComponent } from '../../auth/auth-songs-modal/auth-songs-modal.component';
import { SampleLibraryService } from '../../sample-library/sample-library.service';
import { MAX_BPM, MIN_BPM, ProjectService } from '../project.service';
import { SongPersistenceService } from '../song-persistence.service';

@Component({
  selector: 'app-transport-bar',
  standalone: true,
  imports: [AuthSongsModalComponent],
  templateUrl: './transport-bar.component.html',
  styleUrl: './transport-bar.component.css',
})
export class TransportBarComponent {
  readonly projectService = inject(ProjectService);
  readonly scheduler = inject(SchedulerService);
  readonly sampleLibrary = inject(SampleLibraryService);
  readonly audioExport = inject(AudioExportService);
  readonly auth = inject(AuthService);
  readonly persistence = inject(SongPersistenceService);

  readonly showAccountModal = signal<boolean>(false);

  readonly minBpm = MIN_BPM;
  readonly maxBpm = MAX_BPM;
  readonly barOptions = [2, 4, 8, 12, 16, 24, 32];

  readonly livePosition = computed(() =>
    getPositionAtBeat(this.scheduler.currentBeat(), this.projectService.barLayouts())
  );

  readonly formattedPosition = computed(() => {
    const pos = this.livePosition();
    return `${String(pos.barNumber).padStart(2, '0')} : ${pos.pulseInBar.toFixed(1)}`;
  });

  readonly activeTimeSignature = computed(() => {
    const [num, den] = this.livePosition().timeSignature;
    return `${num}/${den}`;
  });

  readonly hasAnyClips = computed(() =>
    this.projectService.tracks().some((track) => track.clips.length > 0)
  );

  onProjectNameInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.projectService.setProjectName(value);
  }

  onBpmChange(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    if (!Number.isFinite(raw)) return;
    const safeBpm = this.projectService.setBpm(raw);
    this.scheduler.onBpmChanged(safeBpm);
  }

  onBarsChange(event: Event): void {
    const raw = Number((event.target as HTMLSelectElement).value);
    this.projectService.setTotalBars(raw);
  }

  onMasterVolumeChange(event: Event): void {
    const raw = Number((event.target as HTMLInputElement).value);
    this.projectService.setMasterVolume(raw);
    this.scheduler.syncMixToEngine();
  }

  onLoadDemo(): void {
    this.scheduler.stop();
    this.projectService.loadDemoArrangement(this.sampleLibrary.samples());
    this.scheduler.syncMixToEngine();
  }

  onClearClips(): void {
    this.scheduler.stop();
    this.projectService.clearAllClips();
  }

  onExportWav(): void {
    void this.audioExport.exportProjectAsWav();
  }

  onQuickSave(): void {
    if (!this.auth.isAuthenticated()) {
      this.showAccountModal.set(true);
      return;
    }
    void this.persistence.saveCurrentProject(false);
  }
}
