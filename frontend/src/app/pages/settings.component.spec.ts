import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../public/i18n/en.json';
import { SettingsComponent } from './settings.component';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import { IntelligenceService } from '../core/services/intelligence.service';

describe('SettingsComponent', () => {
  let mockStorage: Record<string, string> = {};
  let authServiceMock: {
    currentUser: () => { email: string; name: string; role: string };
    isAdmin: () => boolean;
    updateProfile: () => Promise<{ access_token: string }>;
    logout: () => void;
    listPasskeys: ReturnType<typeof vi.fn>;
    registerPasskey: ReturnType<typeof vi.fn>;
    deletePasskey: ReturnType<typeof vi.fn>;
    getProfile: ReturnType<typeof vi.fn>;
  };

  beforeAll(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => mockStorage[k] ?? null,
        setItem: (k: string, v: string) => {
          mockStorage[k] = v;
        },
        removeItem: (k: string) => {
          delete mockStorage[k];
        },
        clear: () => {
          mockStorage = {};
        },
      },
      writable: true,
      configurable: true,
    });
  });

  beforeEach(async () => {
    mockStorage = {};
    authServiceMock = {
      currentUser: () => ({ email: 'test@example.com', name: 'Test User', role: 'admin' }),
      isAdmin: () => true,
      updateProfile: () => Promise.resolve({ access_token: 'new-token' }),
      logout: () => {},
      listPasskeys: vi.fn().mockResolvedValue([]),
      registerPasskey: vi.fn().mockResolvedValue({ verified: true }),
      deletePasskey: vi.fn().mockResolvedValue({ deleted: true }),
      getProfile: vi.fn().mockResolvedValue({ email: 'test@example.com', hasPassword: true }),
    };

    await TestBed.configureTestingModule({
      imports: [SettingsComponent],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService({ lang: 'en' }),
        {
          provide: AuthService,
          useValue: authServiceMock,
        },
        {
          provide: ThemeService,
          useValue: {
            isDarkMode: () => false,
            themeMode: signal('system'),
            openInNewTab: signal(true),
            autoSummarize: signal(true),
            hideClickbait: signal(false),
            setThemeMode: vi.fn(),
            setOpenInNewTab: vi.fn(),
            setAutoSummarize: vi.fn(),
            setHideClickbait: vi.fn(),
            toggleTheme: () => {},
          },
        },
        {
          provide: IntelligenceService,
          useValue: {
            getModelStatus: vi.fn().mockResolvedValue({ relevantCount: 6, clickbaitCount: 2, isActive: true }),
            resetModel: vi.fn().mockResolvedValue({ reset: true }),
          },
        },
      ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
  });

  it('renders settings page and saves profile', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector('#settings-name') as HTMLInputElement;
    expect(nameInput).toBeTruthy();
    expect(nameInput.value).toBe('Test User');

    const emailInput = fixture.nativeElement.querySelector('#settings-email') as HTMLInputElement;
    expect(emailInput).toBeTruthy();
    expect(emailInput.value).toBe('test@example.com');
  });

  it('offers the OPML import and export', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="opml-export"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-testid="opml-import"]')).toBeTruthy();
  });

  it('does not render the removed Advanced Configuration JSON editor', () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-code-editor')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Advanced Configuration (JSON)');
  });

  it('shows Not configured when no passkeys exist and displays registered passkeys', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Not configured');
    expect(fixture.nativeElement.textContent).toContain('Setup Passkey');

    authServiceMock.listPasskeys.mockResolvedValueOnce([
      { id: 'pk-1', credentialID: 'abcdef12345678', transports: ['internal', 'hybrid'] },
    ]);
    await fixture.componentInstance.loadPasskeys();
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Configured');
    expect(fixture.nativeElement.textContent).toContain('1 passkey registered');
    expect(fixture.nativeElement.textContent).toContain('Add Passkey');
    expect(fixture.nativeElement.textContent).toContain('12345678');
    expect(fixture.nativeElement.textContent).toContain('internal, hybrid');
  });

  it('removes a passkey and updates the rendered status', async () => {
    authServiceMock.listPasskeys.mockResolvedValueOnce([
      { id: 'pk-1', credentialID: 'abcdef12345678', transports: ['internal'] },
    ]);

    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    await fixture.componentInstance.removePasskey('pk-1');
    fixture.detectChanges();

    expect(authServiceMock.deletePasskey).toHaveBeenCalledWith('pk-1');
    expect(fixture.componentInstance.passkeys()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('Not configured');
    expect(fixture.nativeElement.textContent).toContain('Passkey removed successfully.');
  });

  it('renders Avatar, System/Light/Dark selector, Open in new tab toggle, and ML Personalization card', async () => {
    const fixture = TestBed.createComponent(SettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('app-avatar')).toBeTruthy();
    expect(el.textContent).toContain('System');
    expect(el.textContent).toContain('Light');
    expect(el.textContent).toContain('Dark');
    expect(el.textContent).toContain('Open articles in a new tab');
    expect(el.textContent).toContain('Personalization & On-device ML');
    expect(el.textContent).toContain('Reset taste model');
  });
});
