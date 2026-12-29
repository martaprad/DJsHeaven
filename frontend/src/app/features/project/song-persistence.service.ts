import { Injectable, inject, signal } from '@angular/core';
import { SchedulerService } from '../../core/audio/scheduler.service';
import { API_BASE_URL } from '../../core/config/api.config';
import { SongProject } from '../../models';
import { AuthService } from '../auth/auth.service';
import { ProjectService } from './project.service';

export interface SavedSongSummary {
  id: string;
  name: string;
  bpm: number;
  total_bars: number;
  created_at: string;
  updated_at: string;
}

export interface SavedSongDetail extends SavedSongSummary {
  project_data: SongProject;
}

/**
 * Conecta el estado local del secuenciador (ProjectService) con la API REST de FastAPI + PostgreSQL.
 * Mantiene desacoplado el motor de audio de cualquier capa de persistencia concreta.
 */
@Injectable({
  providedIn: 'root',
})
export class SongPersistenceService {
  private readonly apiBaseUrl = inject(API_BASE_URL);
  private readonly authService = inject(AuthService);
  private readonly projectService = inject(ProjectService);
  private readonly scheduler = inject(SchedulerService);

  private readonly savedSongsSignal = signal<SavedSongSummary[]>([]);
  private readonly isBusySignal = signal<boolean>(false);
  private readonly statusMessageSignal = signal<string | null>(null);
  private readonly errorSignal = signal<string | null>(null);

  readonly savedSongs = this.savedSongsSignal.asReadonly();
  readonly isBusy = this.isBusySignal.asReadonly();
  readonly statusMessage = this.statusMessageSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();

  clearFeedback(): void {
    this.statusMessageSignal.set(null);
    this.errorSignal.set(null);
  }

  /** Obtiene la lista de canciones guardadas del usuario autenticado (filtradas por RLS en PostgreSQL). */
  async refreshSongs(): Promise<SavedSongSummary[]> {
    if (!this.authService.isAuthenticated()) {
      this.savedSongsSignal.set([]);
      return [];
    }

    this.isBusySignal.set(true);
    this.errorSignal.set(null);

    try {
      const response = await fetch(`${this.apiBaseUrl}/api/songs`, {
        headers: this.authService.getAuthHeaders(),
      });
      if (!response.ok) {
        throw new Error(await this.extractError(response));
      }
      const list = (await response.json()) as SavedSongSummary[];
      this.savedSongsSignal.set(list);
      return list;
    } catch (err) {
      this.errorSignal.set(err instanceof Error ? err.message : String(err));
      return [];
    } finally {
      this.isBusySignal.set(false);
    }
  }

  /**
   * Guarda el proyecto actual en PostgreSQL.
   * Si ya tiene `id` y `saveAsNew` es false, actualiza (PUT); de lo contrario crea uno nuevo (POST).
   */
  async saveCurrentProject(saveAsNew = false): Promise<SavedSongDetail | null> {
    if (!this.authService.isAuthenticated()) {
      this.errorSignal.set('Inicia sesión para guardar tus canciones en la nube.');
      return null;
    }

    this.isBusySignal.set(true);
    this.errorSignal.set(null);
    this.statusMessageSignal.set(null);

    const project = this.projectService.project();
    const isUpdate = Boolean(project.id) && !saveAsNew;
    const url = isUpdate
      ? `${this.apiBaseUrl}/api/songs/${project.id}`
      : `${this.apiBaseUrl}/api/songs`;
    const method = isUpdate ? 'PUT' : 'POST';

    const payload = {
      name: project.name,
      bpm: project.bpm,
      total_bars: project.totalBars,
      project_data: project,
    };

    try {
      const response = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...this.authService.getAuthHeaders(),
        },
        body: JSON.stringify(payload),
      });

      if (!response.ok) {
        throw new Error(await this.extractError(response));
      }

      const saved = (await response.json()) as SavedSongDetail;
      this.projectService.setPersistenceMetadata(saved.id, saved.created_at, saved.updated_at);
      this.statusMessageSignal.set(
        isUpdate ? `Cambios guardados en "${saved.name}".` : `Canción "${saved.name}" guardada.`
      );
      await this.refreshSongs();
      return saved;
    } catch (err) {
      this.errorSignal.set(err instanceof Error ? err.message : String(err));
      return null;
    } finally {
      this.isBusySignal.set(false);
    }
  }

  /** Carga una canción guardada desde PostgreSQL y la activa en el secuenciador. */
  async loadSong(songId: string): Promise<boolean> {
    if (!this.authService.isAuthenticated()) return false;

    this.isBusySignal.set(true);
    this.errorSignal.set(null);
    this.statusMessageSignal.set(null);

    try {
      const response = await fetch(`${this.apiBaseUrl}/api/songs/${songId}`, {
        headers: this.authService.getAuthHeaders(),
      });
      if (!response.ok) {
        throw new Error(await this.extractError(response));
      }

      const detail = (await response.json()) as SavedSongDetail;
      const hydrated: SongProject = {
        ...detail.project_data,
        id: detail.id,
        name: detail.name,
        bpm: detail.bpm,
        totalBars: detail.total_bars,
        createdAt: detail.created_at,
        updatedAt: detail.updated_at,
      };

      this.scheduler.stop();
      this.projectService.loadProject(hydrated);
      this.scheduler.syncMixToEngine();
      this.statusMessageSignal.set(`Canción "${detail.name}" cargada.`);
      return true;
    } catch (err) {
      this.errorSignal.set(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      this.isBusySignal.set(false);
    }
  }

  /** Elimina una canción guardada del usuario en PostgreSQL. */
  async deleteSong(songId: string): Promise<boolean> {
    if (!this.authService.isAuthenticated()) return false;

    this.isBusySignal.set(true);
    this.errorSignal.set(null);

    try {
      const response = await fetch(`${this.apiBaseUrl}/api/songs/${songId}`, {
        method: 'DELETE',
        headers: this.authService.getAuthHeaders(),
      });
      if (!response.ok && response.status !== 204) {
        throw new Error(await this.extractError(response));
      }

      this.savedSongsSignal.update((songs) => songs.filter((s) => s.id !== songId));
      if (this.projectService.project().id === songId) {
        this.projectService.setPersistenceMetadata(undefined);
      }
      this.statusMessageSignal.set('Canción eliminada.');
      return true;
    } catch (err) {
      this.errorSignal.set(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      this.isBusySignal.set(false);
    }
  }

  private async extractError(response: Response): Promise<string> {
    try {
      const body = (await response.json()) as { detail?: string };
      if (typeof body.detail === 'string') return body.detail;
    } catch {
      // Ignorar si no es JSON
    }
    return `Error HTTP ${response.status} al comunicarse con la API.`;
  }
}
