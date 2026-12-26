import { TestBed } from '@angular/core/testing';
import { ThemeService } from './theme.service';

describe('ThemeService', () => {
  let service: ThemeService;
  let mockStorage: Record<string, string> = {};
  let mediaListeners: Array<(e: { matches: boolean }) => void> = [];
  let mediaMatches = false;

  beforeAll(() => {
    const fakeLocalStorage = {
      getItem: (key: string) => mockStorage[key] ?? null,
      setItem: (key: string, value: string) => {
        mockStorage[key] = value;
      },
      removeItem: (key: string) => {
        delete mockStorage[key];
      },
      clear: () => {
        mockStorage = {};
      },
    };
    Object.defineProperty(globalThis, 'localStorage', {
      value: fakeLocalStorage,
      writable: true,
      configurable: true,
    });
    window.matchMedia = (() => ({
      get matches() {
        return mediaMatches;
      },
      addEventListener: (_event: string, cb: (e: { matches: boolean }) => void) => {
        mediaListeners.push(cb);
      },
      removeEventListener: () => undefined,
    })) as unknown as typeof window.matchMedia;
  });

  beforeEach(() => {
    mockStorage = {};
    mediaListeners = [];
    mediaMatches = false;
    document.documentElement.classList.remove('dark');
    TestBed.configureTestingModule({
      providers: [ThemeService],
    });
    service = TestBed.inject(ThemeService);
  });

  it('does not write to localStorage on first load with no stored value', () => {
    expect(mockStorage['theme']).toBeUndefined();
    expect(globalThis.localStorage.getItem('theme')).toBeNull();
    expect(service.themeMode()).toBe('system');
  });

  it('sets dark theme, adds dark class to documentElement and saves to localStorage', () => {
    service.setDarkTheme();
    expect(service.themeMode()).toBe('dark');
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(globalThis.localStorage.getItem('theme')).toBe('dark');
  });

  it('sets light theme, removes dark class from documentElement and saves to localStorage', () => {
    service.setDarkTheme();
    service.setLightTheme();
    expect(service.themeMode()).toBe('light');
    expect(service.isDarkMode()).toBe(false);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(globalThis.localStorage.getItem('theme')).toBe('light');
  });

  it('toggles theme between dark and light', () => {
    service.setLightTheme();
    expect(service.isDarkMode()).toBe(false);
    service.toggleTheme();
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);
    service.toggleTheme();
    expect(service.isDarkMode()).toBe(false);
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('tracks system prefers-color-scheme changes only when themeMode is system', () => {
    service.setThemeMode('system');
    expect(service.isDarkMode()).toBe(false);

    for (const cb of mediaListeners) cb({ matches: true });
    expect(service.isDarkMode()).toBe(true);
    expect(document.documentElement.classList.contains('dark')).toBe(true);

    service.setThemeMode('light');
    for (const cb of mediaListeners) cb({ matches: true });
    expect(service.isDarkMode()).toBe(false);
  });

  it('keeps the theme-color meta tag on the canvas colour of the active theme', () => {
    const meta = document.createElement('meta');
    meta.name = 'theme-color';
    document.head.append(meta);

    service.setDarkTheme();
    expect(meta.content).toBe('#09090B');
    service.setLightTheme();
    expect(meta.content).toBe('#FAFAFA');

    meta.remove();
  });

  it('persists openInNewTab preference in localStorage', () => {
    expect(service.openInNewTab()).toBe(true);
    service.setOpenInNewTab(false);
    expect(service.openInNewTab()).toBe(false);
    expect(mockStorage['feeder_open_in_new_tab']).toBe('false');
  });
});
