import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import { startAuthentication } from '@simplewebauthn/browser';
import enJson from '../../../public/i18n/en.json';
import { authInterceptor } from '../core/auth.interceptor';
import { SettingsComponent } from './settings.component';

vi.mock('@simplewebauthn/browser', () => ({
  startAuthentication: vi.fn(),
  startRegistration: vi.fn(),
}));

describe('Settings account section', () => {
  let fixture: ComponentFixture<SettingsComponent>;
  let httpMock: HttpTestingController;
  let navigateSpy: ReturnType<typeof vi.spyOn>;
  let storage: Record<string, string>;

  const el = () => fixture.nativeElement as HTMLElement;
  const query = <T extends HTMLElement>(selector: string) => el().querySelector<T>(selector);

  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };

  const type = (selector: string, value: string) => {
    const field = query<HTMLInputElement>(selector)!;
    field.value = value;
    field.dispatchEvent(new Event('input'));
    fixture.detectChanges();
  };

  const click = (selector: string) => {
    query<HTMLButtonElement>(selector)!.click();
    fixture.detectChanges();
  };

  const refuse = { status: 401, statusText: 'Unauthorized' };

  const flushProfile = (profile: { email?: string; hasPassword: boolean }) =>
    httpMock.expectOne({ method: 'GET', url: '/api/auth/me' }).flush({
      id: 'u-1',
      email: 'me@example.com',
      name: null,
      role: 'user',
      createdAt: '2026-01-01T00:00:00.000Z',
      ...profile,
    });

  const render = async (hasPassword: boolean) => {
    fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    httpMock.expectOne({ method: 'GET', url: '/api/auth/passkeys' }).flush([
      { id: 'pk-1', credentialID: 'abcdef12345678', transports: ['internal'] },
    ]);
    flushProfile({ hasPassword });
    await settle();
  };

  beforeEach(() => {
    storage = { access_token: 'my-token' };
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => storage[k] ?? null,
      setItem: (k: string, v: string) => {
        storage[k] = v;
      },
      removeItem: (k: string) => {
        delete storage[k];
      },
    });
    TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideTranslateService({ lang: 'en' }),
      ],
    });
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
    httpMock = TestBed.inject(HttpTestingController);
    navigateSpy = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the passkey list, the password form and the delete-account action', async () => {
    await render(true);

    expect(el().textContent).toContain('1 passkey registered');
    expect(query('#account-current-password')).toBeTruthy();
    expect(query('#account-new-password')).toBeTruthy();
    expect(query('#account-delete-open')).toBeTruthy();
  });

  it('changes the password and clears the form', async () => {
    await render(true);
    type('#account-current-password', 'old-password');
    type('#account-new-password', 'new-password-1');

    click('app-account-settings form button[type=submit]');
    const req = httpMock.expectOne({ method: 'POST', url: '/api/auth/password' });
    expect(req.request.body).toEqual({ current: 'old-password', next: 'new-password-1' });
    req.flush({ message: 'ok' });
    await settle();

    expect(el().textContent).toContain('Password changed successfully.');
    expect(query<HTMLInputElement>('#account-current-password')!.value).toBe('');
  });

  it('shows an error and keeps the session when the current password is wrong', async () => {
    await render(true);
    type('#account-current-password', 'not-my-password');
    type('#account-new-password', 'new-password-1');

    click('app-account-settings form button[type=submit]');
    httpMock.expectOne('/api/auth/password').flush({ message: 'Invalid credentials' }, refuse);
    await settle();
    flushProfile({ hasPassword: true });
    await settle();

    expect(el().textContent).toContain('Incorrect password');
    expect(storage['access_token']).toBe('my-token');
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('ends an expired session instead of blaming the password', async () => {
    await render(true);
    type('#account-current-password', 'my-password');
    type('#account-new-password', 'new-password-1');

    click('app-account-settings form button[type=submit]');
    httpMock.expectOne('/api/auth/password').flush({ message: 'Unauthorized' }, refuse);
    await settle();
    httpMock.expectOne('/api/auth/me').flush({ message: 'Unauthorized' }, refuse);
    await settle();

    expect(storage['access_token']).toBeUndefined();
    expect(navigateSpy).toHaveBeenCalledWith(['/login'], expect.anything());
  });

  it('deletes the account only after the password is confirmed, then ends the session', async () => {
    await render(true);

    click('#account-delete-open button');
    click('#account-delete-confirm button');
    httpMock.expectNone({ method: 'DELETE', url: '/api/auth/me' });

    type('#account-delete-password', 'not-my-password');
    click('#account-delete-confirm button');
    httpMock
      .expectOne({ method: 'DELETE', url: '/api/auth/me' })
      .flush({ message: 'Invalid credentials' }, refuse);
    await settle();
    flushProfile({ hasPassword: true });
    await settle();
    expect(el().textContent).toContain('Incorrect password');
    expect(storage['access_token']).toBe('my-token');

    type('#account-delete-password', 'my-password');
    click('#account-delete-confirm button');
    const req = httpMock.expectOne({ method: 'DELETE', url: '/api/auth/me' });
    expect(req.request.body).toEqual({ password: 'my-password' });
    req.flush({ deleted: true });
    await settle();

    expect(storage['access_token']).toBeUndefined();
    expect(navigateSpy).toHaveBeenCalledWith(['/login']);
  });

  it('has no password form on a passkey-only account and confirms its deletion with the passkey of the current email', async () => {
    vi.mocked(startAuthentication).mockResolvedValue({ id: 'assertion' } as any);
    await render(false);
    expect(query('#account-current-password')).toBeNull();

    click('#account-delete-open button');
    expect(query('#account-delete-password')).toBeNull();
    click('#account-delete-confirm button');
    flushProfile({ email: 'changed@example.com', hasPassword: false });
    await settle();
    const options = httpMock.expectOne({ method: 'POST', url: '/api/auth/passkey/options' });
    expect(options.request.body).toEqual({ email: 'changed@example.com' });
    options.flush({ challenge: 'c' });
    await settle();

    const req = httpMock.expectOne({ method: 'DELETE', url: '/api/auth/me' });
    expect(req.request.body).toEqual({ clientResponse: { id: 'assertion' } });
    req.flush({ deleted: true });
    await settle();
    expect(storage['access_token']).toBeUndefined();
  });
});
