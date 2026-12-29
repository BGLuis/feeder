import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { startRegistration } from '@simplewebauthn/browser';
import { firstValueFrom } from 'rxjs';
import { tap } from 'rxjs/operators';
import { API_BASE_URL } from './api.token';
import { START_PASSKEY_AUTHENTICATION } from './passkey.token';

export interface AuthResponse {
  access_token: string;
}

export enum UserRole {
  ADMIN = 'admin',
  USER = 'user',
}

export interface UserPayload {
  email: string;
  sub: string;
  role?: UserRole;
  name?: string;
}

export interface PasskeyCredential {
  id: string;
  credentialID: string;
  transports: string[];
}

export interface AccountProfile {
  id: string;
  email: string;
  name: string | null;
  role: UserRole;
  createdAt: string;
  hasPassword: boolean;
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private startAuthentication = inject(START_PASSKEY_AUTHENTICATION);
  private apiUrl = `${this.apiBaseUrl}/auth`;
  
  currentUser = signal<UserPayload | null>(null);

  constructor() {
    this.loadUserFromToken();
  }

  isAdmin(): boolean {
    return this.currentUser()?.role === UserRole.ADMIN;
  }

  private loadUserFromToken() {
    const token = localStorage.getItem('access_token');
    if (token) {
      try {
        const payload = JSON.parse(atob(token.split('.')[1]));
        this.currentUser.set({ email: payload.email, sub: payload.sub, role: payload.role, name: payload.name });
      } catch (e) {
        this.currentUser.set(null);
      }
    } else {
      this.currentUser.set(null);
    }
  }

  logout() {
    localStorage.removeItem('access_token');
    this.currentUser.set(null);
  }

  private saveToken(response: AuthResponse) {
    if (response && response.access_token) {
      localStorage.setItem('access_token', response.access_token);
      this.loadUserFromToken();
    }
  }

  updateProfile(name?: string, email?: string) {
    return firstValueFrom(
      this.http.patch<AuthResponse>(`${this.apiUrl}/profile`, { name, email }).pipe(
        tap(res => this.saveToken(res))
      )
    );
  }

  login(email: string, password?: string) {
    return firstValueFrom(
      this.http.post<AuthResponse>(`${this.apiUrl}/login`, { email, password }).pipe(
        tap(res => this.saveToken(res))
      )
    );
  }

  register(email: string, password?: string) {
    return firstValueFrom(
      this.http.post<AuthResponse>(`${this.apiUrl}/register`, { email, password }).pipe(
        tap(res => this.saveToken(res))
      )
    );
  }

  async loginWithPasskey(email?: string) {
    const normalizedEmail = email?.trim();
    const emailPayload = normalizedEmail ? { email: normalizedEmail } : {};

    // 1) Pegar opções
    const options = await firstValueFrom(
      this.http.post<any>(`${this.apiUrl}/passkey/options`, emailPayload)
    );

    // 2) Chamar biometria no browser
    const asseResp = await this.startAuthentication({ optionsJSON: options });

    // 3) Verificar e pegar JWT
    const verifyRes = await firstValueFrom(
      this.http.post<AuthResponse>(`${this.apiUrl}/passkey/verify`, {
        ...emailPayload,
        clientResponse: asseResp
      }).pipe(
        tap(res => this.saveToken(res))
      )
    );

    return verifyRes;
  }

  async registerPasskey() {
    // 1) Pegar opções (o backend usa o usuário do token)
    const options = await firstValueFrom(
      this.http.post<any>(`${this.apiUrl}/passkey/register/options`, {})
    );

    // 2) Chamar biometria no browser
    const attResp = await startRegistration({ optionsJSON: options });

    // 3) Verificar e vincular a passkey à conta logada
    return firstValueFrom(
      this.http.post<{ verified: boolean }>(`${this.apiUrl}/passkey/register/verify`, {
        clientResponse: attResp
      })
    );
  }

  listPasskeys() {
    return firstValueFrom(this.http.get<PasskeyCredential[]>(`${this.apiUrl}/passkeys`));
  }

  deletePasskey(id: string) {
    return firstValueFrom(
      this.http.delete<{ deleted: boolean }>(`${this.apiUrl}/passkeys/${id}`)
    );
  }

  getProfile() {
    return firstValueFrom(this.http.get<AccountProfile>(`${this.apiUrl}/me`));
  }

  changePassword(current: string, next: string) {
    return firstValueFrom(
      this.http.post<{ message: string }>(`${this.apiUrl}/password`, { current, next })
    );
  }

  deleteAccountWithPassword(password: string) {
    return this.deleteAccount({ password });
  }

  async deleteAccountWithPasskey() {
    // Read again: the challenge is bound to the email, which may have changed
    // since the page was opened.
    const { email } = await this.getProfile();
    const options = await firstValueFrom(
      this.http.post<any>(`${this.apiUrl}/passkey/options`, { email })
    );
    const clientResponse = await this.startAuthentication({ optionsJSON: options });
    return this.deleteAccount({ clientResponse });
  }

  private deleteAccount(body: { password: string } | { clientResponse: unknown }) {
    return firstValueFrom(
      this.http.delete<{ deleted: boolean }>(`${this.apiUrl}/me`, { body }).pipe(
        tap(() => this.logout())
      )
    );
  }
}
