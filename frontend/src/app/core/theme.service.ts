import { Injectable, signal } from '@angular/core';

export type ThemeMode = 'system' | 'light' | 'dark';

const THEME_KEY = 'theme';
const OPEN_NEW_TAB_KEY = 'feeder_open_in_new_tab';
const AUTO_SUMMARIZE_KEY = 'feeder_auto_summarize';
const HIDE_CLICKBAIT_KEY = 'feeder_hide_clickbait';

// --color-bg-canvas of tokens.css in each theme. The browser needs the literal
// value: a meta tag cannot use a CSS variable.
const THEME_COLOR = { light: '#FAFAFA', dark: '#09090B' };

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  isDarkMode = signal<boolean>(false);
  themeMode = signal<ThemeMode>('system');
  openInNewTab = signal<boolean>(this.readBool(OPEN_NEW_TAB_KEY, true));
  autoSummarize = signal<boolean>(this.readBool(AUTO_SUMMARIZE_KEY, true));
  hideClickbait = signal<boolean>(this.readBool(HIDE_CLICKBAIT_KEY, false));

  constructor() {
    this.initTheme();
  }

  private initTheme() {
    if (typeof window === 'undefined') return;

    const stored = this.safeGet(THEME_KEY);
    if (stored === 'light') {
      this.themeMode.set('light');
      this.applyTheme(false);
    } else if (stored === 'dark') {
      this.themeMode.set('dark');
      this.applyTheme(true);
    } else {
      this.themeMode.set('system');
      const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
      this.applyTheme(Boolean(mediaQuery?.matches));
    }

    const mediaQuery = window.matchMedia?.('(prefers-color-scheme: dark)');
    mediaQuery?.addEventListener?.('change', (e) => {
      if (this.themeMode() === 'system') {
        this.applyTheme(e.matches);
      }
    });
  }

  setThemeMode(mode: ThemeMode) {
    this.themeMode.set(mode);
    if (mode === 'dark') {
      this.applyTheme(true);
    } else if (mode === 'light') {
      this.applyTheme(false);
    } else {
      const dark =
        typeof window !== 'undefined'
          ? Boolean(window.matchMedia?.('(prefers-color-scheme: dark)')?.matches)
          : false;
      this.applyTheme(dark);
    }
    this.safeSet(THEME_KEY, mode);
  }

  toggleTheme() {
    if (this.isDarkMode()) {
      this.setLightTheme();
    } else {
      this.setDarkTheme();
    }
  }

  setDarkTheme() {
    this.setThemeMode('dark');
  }

  setLightTheme() {
    this.setThemeMode('light');
  }

  setSystemTheme() {
    this.setThemeMode('system');
  }

  setOpenInNewTab(value: boolean) {
    this.openInNewTab.set(value);
    this.safeSet(OPEN_NEW_TAB_KEY, String(value));
  }

  setAutoSummarize(value: boolean) {
    this.autoSummarize.set(value);
    this.safeSet(AUTO_SUMMARIZE_KEY, String(value));
  }

  setHideClickbait(value: boolean) {
    this.hideClickbait.set(value);
    this.safeSet(HIDE_CLICKBAIT_KEY, String(value));
  }

  private applyTheme(dark: boolean) {
    this.isDarkMode.set(dark);
    if (typeof document !== 'undefined') {
      if (dark) {
        document.documentElement.classList.add('dark');
      } else {
        document.documentElement.classList.remove('dark');
      }
      document
        .querySelector('meta[name="theme-color"]')
        ?.setAttribute('content', dark ? THEME_COLOR.dark : THEME_COLOR.light);
    }
  }

  private readBool(key: string, fallback: boolean): boolean {
    const raw = this.safeGet(key);
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    return fallback;
  }

  private safeGet(key: string): string | null {
    try {
      return typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null;
    } catch {
      return null;
    }
  }

  private safeSet(key: string, value: string) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(key, value);
      }
    } catch {
      /* ignore private mode / quota */
    }
  }
}
