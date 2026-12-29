import { Component, EventEmitter, Output, inject, signal } from '@angular/core';
import { SchedulerService } from '../../../core/audio/scheduler.service';
import { AudioSample, SampleCategory, SampleType } from '../../../models';
import { ProjectService } from '../../project/project.service';
import { SAMPLE_CATEGORIES, SampleLibraryService } from '../sample-library.service';

@Component({
  selector: 'app-sample-browser',
  standalone: true,
  templateUrl: './sample-browser.component.html',
  styleUrl: './sample-browser.component.css',
})
export class SampleBrowserComponent {
  readonly library = inject(SampleLibraryService);
  readonly scheduler = inject(SchedulerService);
  readonly projectService = inject(ProjectService);

  readonly categories = SAMPLE_CATEGORIES;
  readonly activeSampleId = signal<string | null>(null);

  @Output() readonly sampleSelected = new EventEmitter<AudioSample>();

  onSearchInput(event: Event): void {
    const value = (event.target as HTMLInputElement).value;
    this.library.searchQuery.set(value);
  }

  onSelectCategory(category: SampleCategory | 'all'): void {
    this.library.selectedCategory.set(category);
  }

  onSelectType(type: SampleType | 'all'): void {
    this.library.selectedType.set(type);
  }

  selectSample(sample: AudioSample): void {
    this.activeSampleId.set(sample.id);
    this.sampleSelected.emit(sample);
  }

  previewSample(sample: AudioSample, event: MouseEvent): void {
    event.stopPropagation();
    this.selectSample(sample);
    void this.scheduler.previewLibrarySample(sample);
  }

  quickAddToSelectedTrack(sample: AudioSample, event: MouseEvent): void {
    event.stopPropagation();
    const project = this.projectService.project();
    const targetTrackId = this.projectService.selectedTrackId() ?? project.tracks[0]?.id;
    if (!targetTrackId) return;

    const track = project.tracks.find((t) => t.id === targetTrackId);
    const totalBeats = this.projectService.totalBeats();

    // Busca el siguiente hueco libre múltiplo de 4 beats (o el beat 0 si está vacío).
    let nextBeat = 0;
    if (track && track.clips.length > 0) {
      const lastClip = track.clips[track.clips.length - 1];
      nextBeat = lastClip.startBeat + lastClip.durationBeats;
      if (nextBeat >= totalBeats) {
        nextBeat = 0;
      }
    }

    this.projectService.addClip(targetTrackId, sample, nextBeat);
  }

  onDragStart(event: DragEvent, sample: AudioSample): void {
    this.selectSample(sample);
    event.dataTransfer?.setData('application/x-djsheaven-sample', sample.id);
    event.dataTransfer?.setData('text/plain', sample.id);
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'copy';
    }
  }
}
