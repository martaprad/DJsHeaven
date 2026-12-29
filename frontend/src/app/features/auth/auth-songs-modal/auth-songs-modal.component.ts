import { DatePipe } from '@angular/common';
import { Component, EventEmitter, OnInit, Output, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ProjectService } from '../../project/project.service';
import { SongPersistenceService } from '../../project/song-persistence.service';
import { AuthService } from '../auth.service';

@Component({
  selector: 'app-auth-songs-modal',
  standalone: true,
  imports: [FormsModule, DatePipe],
  templateUrl: './auth-songs-modal.component.html',
  styleUrl: './auth-songs-modal.component.css',
})
export class AuthSongsModalComponent implements OnInit {
  readonly auth = inject(AuthService);
  readonly persistence = inject(SongPersistenceService);
  readonly projectService = inject(ProjectService);

  @Output() readonly closed = new EventEmitter<void>();

  readonly authMode = signal<'login' | 'register'>('login');
  username = '';
  password = '';

  ngOnInit(): void {
    this.auth.clearError();
    this.persistence.clearFeedback();
    if (this.auth.isAuthenticated()) {
      void this.persistence.refreshSongs();
    }
  }

  setMode(mode: 'login' | 'register'): void {
    this.authMode.set(mode);
    this.auth.clearError();
  }

  async onSubmitAuth(): Promise<void> {
    if (!this.username.trim() || this.password.length < 6) return;
    const ok =
      this.authMode() === 'register'
        ? await this.auth.register(this.username, this.password)
        : await this.auth.login(this.username, this.password);

    if (ok) {
      this.password = '';
      await this.persistence.refreshSongs();
    }
  }

  async onSaveCurrent(saveAsNew = false): Promise<void> {
    await this.persistence.saveCurrentProject(saveAsNew);
  }

  async onLoadSong(songId: string): Promise<void> {
    const ok = await this.persistence.loadSong(songId);
    if (ok) {
      this.closed.emit();
    }
  }

  async onDeleteSong(songId: string): Promise<void> {
    await this.persistence.deleteSong(songId);
  }

  onLogout(): void {
    this.auth.logout();
    this.persistence.clearFeedback();
  }
}
