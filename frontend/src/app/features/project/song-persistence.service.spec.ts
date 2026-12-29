import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { SchedulerService } from '../../core/audio/scheduler.service';
import { API_BASE_URL } from '../../core/config/api.config';
import { AuthService } from '../auth/auth.service';
import { ProjectService } from './project.service';
import { SongPersistenceService } from './song-persistence.service';

describe('SongPersistenceService', () => {
  let persistence: SongPersistenceService;
  let projectService: ProjectService;
  let authService: AuthService;
  let schedulerSpy: jasmine.SpyObj<SchedulerService>;

  beforeEach(async () => {
    localStorage.clear();
    schedulerSpy = jasmine.createSpyObj<SchedulerService>('SchedulerService', [
      'stop',
      'syncMixToEngine',
    ]);

    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: API_BASE_URL, useValue: 'http://api.test:8000' },
        { provide: SchedulerService, useValue: schedulerSpy },
      ],
    });

    persistence = TestBed.inject(SongPersistenceService);
    projectService = TestBed.inject(ProjectService);
    authService = TestBed.inject(AuthService);

    // Simulamos sesión autenticada
    spyOn(window, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          access_token: 'jwt-valid',
          token_type: 'bearer',
          user: { id: 'u-1', username: 'marta', created_at: '2026-12-07T18:00:00Z' },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    await authService.login('marta', 'secret123');
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('crea con POST una canción nueva y actualiza con PUT cuando ya tiene id', async () => {
    const fetchSpy = window.fetch as jasmine.Spy;
    fetchSpy.calls.reset();

    const savedDetail = {
      id: 'song-uuid-1',
      name: 'Hit 2000',
      bpm: 128,
      total_bars: 4,
      created_at: '2026-12-07T18:00:00Z',
      updated_at: '2026-12-07T18:00:00Z',
      project_data: projectService.project(),
    };

    fetchSpy.and.callFake(async (url: string, init?: RequestInit) => {
      if (url.endsWith('/api/songs') && (!init?.method || init.method === 'GET')) {
        return new Response(JSON.stringify([savedDetail]), { status: 200 });
      }
      return new Response(JSON.stringify(savedDetail), { status: 201 });
    });

    projectService.createNewProject('Hit 2000', 128, 4);
    const created = await persistence.saveCurrentProject(false);
    expect(created?.id).toBe('song-uuid-1');
    expect(projectService.project().id).toBe('song-uuid-1');
    expect(fetchSpy.calls.argsFor(0)[1].method).toBe('POST');

    fetchSpy.calls.reset();
    await persistence.saveCurrentProject(false);
    expect(fetchSpy.calls.argsFor(0)[0]).toBe('http://api.test:8000/api/songs/song-uuid-1');
    expect(fetchSpy.calls.argsFor(0)[1].method).toBe('PUT');
  });

  it('carga una canción guardada en ProjectService y detiene/sincroniza el Scheduler', async () => {
    const fetchSpy = window.fetch as jasmine.Spy;
    const loadedProject = projectService.createNewProject('Loaded Track', 135, 8);
    projectService.createNewProject('Otra', 120, 4);

    fetchSpy.and.resolveTo(
      new Response(
        JSON.stringify({
          id: 'song-uuid-9',
          name: 'Loaded Track',
          bpm: 135,
          total_bars: 8,
          created_at: '2026-12-07T18:00:00Z',
          updated_at: '2026-12-07T18:05:00Z',
          project_data: loadedProject,
        }),
        { status: 200 }
      )
    );

    const ok = await persistence.loadSong('song-uuid-9');
    expect(ok).toBeTrue();
    expect(projectService.project().id).toBe('song-uuid-9');
    expect(projectService.bpm()).toBe(135);
    expect(schedulerSpy.stop).toHaveBeenCalled();
    expect(schedulerSpy.syncMixToEngine).toHaveBeenCalled();
  });
});
