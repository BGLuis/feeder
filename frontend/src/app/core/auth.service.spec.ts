import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { AuthService } from './auth.service';

const mockStorage: any = {};
globalThis.localStorage = {
  getItem: (k: string) => mockStorage[k] || null,
  setItem: (k: string, v: string) => { mockStorage[k] = v; },
  clear: () => Object.keys(mockStorage).forEach(k => delete mockStorage[k])
} as any;

describe('AuthService', () => {
  let service: AuthService;
  let httpTesting: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        AuthService,
        provideHttpClient(),
        provideHttpClientTesting()
      ]
    });
    service = TestBed.inject(AuthService);
    httpTesting = TestBed.inject(HttpTestingController);
    localStorage.clear();
  });

  afterEach(() => {
    httpTesting.verify();
  });

  it('should save token on successful login', async () => {
    const promise = service.login('test@test.com', 'password');
    const req = httpTesting.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    req.flush({ access_token: 'fake-jwt-token' });

    await promise;
    expect(localStorage.getItem('access_token')).toBe('fake-jwt-token');
  });

  it('asks for passkey sign-in options without a registration action', async () => {
    const promise = service.loginWithPasskey('test@test.com');
    const req = httpTesting.expectOne('/api/auth/passkey/options');
    expect(req.request.body).toEqual({ email: 'test@test.com' });
    req.flush('Unavailable', { status: 503, statusText: 'Unavailable' });

    await expect(promise).rejects.toMatchObject({ status: 503 });
  });

  it('asks for discoverable passkey sign-in options without email when omitted', async () => {
    const promise = service.loginWithPasskey();
    const req = httpTesting.expectOne('/api/auth/passkey/options');
    expect(req.request.body).toEqual({});
    req.flush('Unavailable', { status: 503, statusText: 'Unavailable' });

    await expect(promise).rejects.toMatchObject({ status: 503 });
  });

  it('registers a passkey through the session route, without sending an email', async () => {
    const promise = service.registerPasskey();
    const req = httpTesting.expectOne('/api/auth/passkey/register/options');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush('Unavailable', { status: 503, statusText: 'Unavailable' });

    await expect(promise).rejects.toMatchObject({ status: 503 });
  });

  it('lists registered passkeys for the current user', async () => {
    const mockPasskeys = [
      { id: 'pk-1', credentialID: 'cred-12345678', transports: ['internal'] },
    ];
    const promise = service.listPasskeys();
    const req = httpTesting.expectOne('/api/auth/passkeys');
    expect(req.request.method).toBe('GET');
    req.flush(mockPasskeys);

    await expect(promise).resolves.toEqual(mockPasskeys);
  });

  it('deletes a passkey by id', async () => {
    const promise = service.deletePasskey('pk-1');
    const req = httpTesting.expectOne('/api/auth/passkeys/pk-1');
    expect(req.request.method).toBe('DELETE');
    req.flush({ deleted: true });

    await expect(promise).resolves.toEqual({ deleted: true });
  });

  it('should propagate error on failed login', async () => {
    const promise = service.login('test@test.com', 'wrong');
    const req = httpTesting.expectOne('/api/auth/login');
    req.flush('Unauthorized', { status: 401, statusText: 'Unauthorized' });

    try {
      await promise;
      expect(true).toBe(false); // Should not reach here
    } catch (error: any) {
      expect(error.status).toBe(401);
      expect(localStorage.getItem('access_token')).toBeNull();
    }
  });
});
