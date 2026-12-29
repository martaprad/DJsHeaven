import { Injectable, computed, inject, signal } from '@angular/core';
import { API_BASE_URL } from '../../core/config/api.config';

export interface AuthUser {
  id: string;
  username: string;
  role?: 'user' | 'admin';
  created_at: string;
}

export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

const AUTH_TOKEN_STORAGE_KEY = 'djsheaven_auth_token';

/**
 * Gestiona la sesión del usuario (Modo Prueba por defecto + Registro/Login JWT con FastAPI).
 *
 * - Sin sesión iniciada, la aplicación funciona 100% en Modo Prueba.
 * - Con sesión iniciada, envía el token Bearer para guardar/cargar canciones protegidas por RLS.
 */
@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly apiBaseUrl = inject(API_BASE_URL);

  private readonly userSignal = signal<AuthUser | null>(null);
  private readonly tokenSignal = signal<string | null>(this.readStoredToken());
  private readonly isLoadingSignal = signal<boolean>(false);
  private readonly errorSignal = signal<string | null>(null);

  readonly user = this.userSignal.asReadonly();
  readonly token = this.tokenSignal.asReadonly();
  readonly isAuthenticated = computed(() => this.userSignal() !== null && this.tokenSignal() !== null);
  readonly isLoading = this.isLoadingSignal.asReadonly();
  readonly error = this.errorSignal.asReadonly();

  /** Restaura la sesión previa al abrir la app sin bloquear nunca el Modo Prueba si la API está apagada. */
  async restoreSession(): Promise<boolean> {
    const storedToken = this.tokenSignal();
    if (!storedToken) return false;

    try {
      const response = await fetch(`${this.apiBaseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${storedToken}` },
      });

      if (!response.ok) {
        this.clearSession();
        return false;
      }

      const user = (await response.json()) as AuthUser;
      this.userSignal.set(user);
      return true;
    } catch {
      // Si el backend no está levantado aún, mantenemos la app funcionando en modo prueba sin errores molestos.
      return false;
    }
  }

  /** Registra un nuevo usuario (solo usuario y contraseña, validando que no exista duplicado). */
  async register(username: string, password: string): Promise<boolean> {
    return this.authenticate('/api/auth/register', username, password);
  }

  /** Inicia sesión con usuario y contraseña existentes. */
  async login(username: string, password: string): Promise<boolean> {
    return this.authenticate('/api/auth/login', username, password);
  }

  /** Cierra sesión y vuelve al Modo Prueba. */
  logout(): void {
    this.clearSession();
    this.errorSignal.set(null);
  }

  clearError(): void {
    this.errorSignal.set(null);
  }

  /** Cabeceras Authorization Bearer listas para fetch(). */
  getAuthHeaders(): Record<string, string> {
    const currentToken = this.tokenSignal();
    return currentToken ? { Authorization: `Bearer ${currentToken}` } : {};
  }

  private async authenticate(
    endpoint: '/api/auth/register' | '/api/auth/login',
    username: string,
    password: string
  ): Promise<boolean> {
    this.isLoadingSignal.set(true);
    this.errorSignal.set(null);

    try {
      const response = await fetch(`${this.apiBaseUrl}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: username.trim(), password }),
      });

      if (!response.ok) {
        const errorText = await this.extractApiError(response);
        this.errorSignal.set(errorText);
        return false;
      }

      const data = (await response.json()) as AuthResponse;
      this.tokenSignal.set(data.access_token);
      this.userSignal.set(data.user);
      this.persistToken(data.access_token);
      return true;
    } catch {
      this.errorSignal.set(
        `No se pudo conectar con la API (${this.apiBaseUrl}). Verifica que el backend FastAPI esté encendido.`
      );
      return false;
    } finally {
      this.isLoadingSignal.set(false);
    }
  }

  private async extractApiError(response: Response): Promise<string> {
    try {
      const data = (await response.json()) as { detail?: string | { msg?: string }[] };
      if (typeof data.detail === 'string') {
        return data.detail;
      }
      if (Array.isArray(data.detail) && data.detail[0]?.msg) {
        return data.detail[0].msg;
      }
    } catch {
      // Ignorar si no es JSON
    }
    return `Error HTTP ${response.status} al autenticar.`;
  }

  private clearSession(): void {
    this.userSignal.set(null);
    this.tokenSignal.set(null);
    try {
      localStorage.removeItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      // Ignorar en entornos sin localStorage
    }
  }

  private persistToken(token: string): void {
    try {
      localStorage.setItem(AUTH_TOKEN_STORAGE_KEY, token);
    } catch {
      // Ignorar en entornos sin localStorage
    }
  }

  private readStoredToken(): string | null {
    try {
      return localStorage.getItem(AUTH_TOKEN_STORAGE_KEY);
    } catch {
      return null;
    }
  }
}
