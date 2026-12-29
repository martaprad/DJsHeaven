import { Component, OnInit, inject, signal } from '@angular/core';
import { AuthService } from './features/auth/auth.service';
import { TrackMixerComponent } from './features/mixer/track-mixer/track-mixer.component';
import { TransportBarComponent } from './features/project/transport-bar/transport-bar.component';
import { SampleBrowserComponent } from './features/sample-library/sample-browser/sample-browser.component';
import { SampleLibraryService } from './features/sample-library/sample-library.service';
import { ClipDeckComponent } from './features/timeline/clip-deck/clip-deck.component';
import { TimelineGridComponent } from './features/timeline/timeline-grid/timeline-grid.component';
import { AudioSample } from './models';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    TransportBarComponent,
    SampleBrowserComponent,
    TimelineGridComponent,
    ClipDeckComponent,
    TrackMixerComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  private readonly sampleLibrary = inject(SampleLibraryService);
  private readonly authService = inject(AuthService);

  protected readonly title = 'DJsHeaven Studio';
  protected readonly selectedSample = signal<AudioSample | null>(null);

  ngOnInit(): void {
    void this.sampleLibrary.loadCatalog();
    void this.authService.restoreSession();
  }

  onSampleSelected(sample: AudioSample): void {
    this.selectedSample.set(sample);
  }
}
