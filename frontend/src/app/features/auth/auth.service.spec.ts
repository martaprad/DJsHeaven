import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../../core/config/api.config';
import { AuthService } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: API_BASE_URL, useValue: 'http://api.test:8000' },
      ],
    });
    service = TestBed.inject(AuthService);
  });

  afterEach(() => {
    localStorage.clear();
  });

  it('inicia en Modo Prueba (sin sesión) por defecto', () => {
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.user()).toBeNull();
    expect(service.getAuthHeaders()).toEqual({});
  });

  it('registra un usuario, almacena el JWT y permite cerrar sesión', async () => {
    const fetchSpy = spyOn(window, 'fetch').and.resolveTo(
      new Response(
        JSON.stringify({
          access_token: 'jwt-token-123',
          token_type: 'bearer',
          user: { id: 'u-1', username: 'marta', created_at: '2026-12-07T18:00:00Z' },
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const ok = await service.register('marta', 'secret123');
    expect(ok).toBeTrue();
    expect(service.isAuthenticated()).toBeTrue();
    expect(service.user()?.username).toBe('marta');
    expect(service.getAuthHeaders()).toEqual({ Authorization: 'Bearer jwt-token-123' });
    expect(fetchSpy).toHaveBeenCalledWith(
      'http://api.test:8000/api/auth/register',
      jasmine.objectContaining({ method: 'POST' })
    );

    service.logout();
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.getAuthHeaders()).toEqual({});
  });

  it('muestra el error del backend si el usuario ya existe (409 Conflict)', async () => {
    spyOn(window, 'fetch').and.resolveTo(
      new Response(JSON.stringify({ detail: 'Ese nombre de usuario ya está registrado.' }), {
        status: 409,
        headers: { 'Content-Type': 'application/json' },
      })
    );

    const ok = await service.register('marta', 'secret123');
    expect(ok).toBeFalse();
    expect(service.isAuthenticated()).toBeFalse();
    expect(service.error()).toContain('ya está registrado');
  });
});
