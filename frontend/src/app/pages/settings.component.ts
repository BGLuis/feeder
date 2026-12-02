import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AuthService, PasskeyCredential } from '../core/auth.service';
import { WebhooksConfigComponent } from './webhooks-config.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { ThemeMode, ThemeService } from '../core/theme.service';
import { IntelligenceService, ModelStatus } from '../core/services/intelligence.service';
import { ToastService } from '../core/services/toast.service';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { AvatarComponent } from '../ui/atoms/avatar.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { SelectComponent } from '../ui/atoms/select.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import {
  LucideUser,
  LucideShieldCheck,
  LucideSliders,
  LucideServer,
  LucideKeyRound,
  LucideArrowRight,
  LucideTrash2,
  LucideSparkles,
  LucideRotateCcw,
} from '@lucide/angular';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    WebhooksConfigComponent,
    TranslatePipe,
    PageHeaderComponent,
    SettingRowComponent,
    AlertComponent,
    AvatarComponent,
    ButtonComponent,
    BadgeComponent,
    ToggleComponent,
    SelectComponent,
    SegmentedComponent,
    LucideUser,
    LucideShieldCheck,
    LucideSliders,
    LucideServer,
    LucideKeyRound,
    LucideArrowRight,
    LucideTrash2,
    LucideSparkles,
    LucideRotateCcw,
  ],
  template: `
    <div class="max-w-[800px] mx-auto">
      <app-page-header
        [title]="'SETTINGS.TITLE' | translate"
        [subtitle]="'SETTINGS.SUBTITLE' | translate"
      ></app-page-header>

      <div class="flex flex-col gap-8">
        <!-- Profile Section -->
        <section
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
        >
          <div class="flex items-center gap-4 mb-6">
            <app-avatar [name]="avatarName()" size="lg"></app-avatar>
            <div>
              <h2 class="text-heading-h2 font-medium text-text-primary flex items-center gap-2.5">
                <svg lucideUser class="w-5 h-5 text-icon-secondary"></svg>
                <span>{{ 'SETTINGS.PROFILE_TITLE' | translate }}</span>
              </h2>
              <p class="text-body-sm text-text-secondary mt-0.5">
                {{ authService.currentUser()?.email }}
              </p>
            </div>
          </div>

          <form [formGroup]="profileForm" (ngSubmit)="saveProfile()" class="flex flex-col gap-5">
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div class="flex flex-col gap-1.5">
                <label for="settings-name" class="text-label text-text-primary">
                  {{ 'SETTINGS.DISPLAY_NAME' | translate }}
                </label>
                <input
                  id="settings-name"
                  type="text"
                  formControlName="name"
                  placeholder="John Doe"
                  class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm transition-colors"
                />
              </div>

              <div class="flex flex-col gap-1.5">
                <label for="settings-email" class="text-label text-text-primary">
                  {{ 'SETTINGS.EMAIL_ADDRESS' | translate }}
                </label>
                <input
                  id="settings-email"
                  type="email"
                  formControlName="email"
                  class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring text-sm transition-colors"
                />
              </div>
            </div>

            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pt-2">
              <div class="flex items-center gap-2.5">
                <span class="text-label text-text-primary">{{ 'SETTINGS.ACCOUNT_ROLE' | translate }}:</span>
                <app-badge
                  [label]="authService.currentUser()?.role || 'Member'"
                  tone="accent"
                  [dot]="true"
                ></app-badge>
              </div>

              <app-button
                (click)="saveProfile()"
                [disabled]="profileForm.invalid || !profileForm.dirty || loading()"
                variant="primary"
                size="md"
              >
                @if (loading()) {
                  <span
                    class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1.5"
                  ></span>
                }
                {{ 'COMMON.SAVE_CHANGES' | translate }}
              </app-button>
            </div>

            @if (successMessage()) {
              <app-alert tone="success" [description]="successMessage()"></app-alert>
            }
            @if (errorMessage()) {
              <app-alert tone="danger" [description]="errorMessage()"></app-alert>
            }
          </form>
        </section>

        <!-- Security & Passkeys Section -->
        <section
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
        >
          <h2 class="text-heading-h2 font-medium text-text-primary mb-6 flex items-center gap-2.5">
            <svg lucideShieldCheck class="w-5 h-5 text-icon-secondary"></svg>
            <span>{{ 'SETTINGS.SECURITY_TITLE' | translate }}</span>
          </h2>

          <div class="flex flex-col gap-4">
            <p class="text-body-sm text-text-secondary leading-relaxed">
              {{ 'SETTINGS.SECURITY_DESC' | translate }}
            </p>

            <div
              class="flex flex-col sm:flex-row sm:items-center justify-between p-4 bg-bg-field border border-border-default rounded-xl gap-4"
            >
              <div class="flex items-center gap-3.5">
                <div
                  class="w-10 h-10 rounded-full bg-bg-muted flex items-center justify-center text-icon-secondary shrink-0"
                >
                  <svg lucideKeyRound class="w-5 h-5"></svg>
                </div>
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <p class="text-sm font-medium text-text-primary">
                      {{ 'SETTINGS.HARDWARE_PASSKEYS' | translate }}
                    </p>
                    @if (!passkeysLoading() && !passkeysError()) {
                      <app-badge
                        [label]="
                          passkeys().length > 0
                            ? ('SETTINGS.CONFIGURED' | translate)
                            : ('SETTINGS.NOT_CONFIGURED' | translate)
                        "
                        [tone]="passkeys().length > 0 ? 'accent' : 'neutral'"
                        [dot]="true"
                      ></app-badge>
                    }
                  </div>
                  <p class="text-xs text-text-tertiary mt-0.5">
                    @if (passkeysLoading()) {
                      {{ 'SETTINGS.PASSKEYS_CHECKING' | translate }}
                    } @else if (passkeysError()) {
                      {{ 'SETTINGS.PASSKEYS_ERROR' | translate }}
                    } @else if (passkeys().length === 0) {
                      {{ 'SETTINGS.PASSKEYS_NONE' | translate }}
                    } @else if (passkeys().length === 1) {
                      {{ 'SETTINGS.PASSKEYS_ONE' | translate }}
                    } @else {
                      {{ 'SETTINGS.PASSKEYS_MANY' | translate: { count: passkeys().length } }}
                    }
                  </p>
                </div>
              </div>

              <app-button (click)="setupPasskey()" variant="secondary" size="md">
                {{
                  passkeys().length > 0
                    ? ('SETTINGS.ADD_PASSKEY' | translate)
                    : ('SETTINGS.SETUP_PASSKEY' | translate)
                }}
              </app-button>
            </div>

            @if (passkeys().length > 0) {
              <div class="flex flex-col gap-2.5">
                @for (passkey of passkeys(); track passkey.id; let i = $index) {
                  <div
                    class="flex items-center justify-between gap-4 px-4 py-3 rounded-xl border border-border-default bg-bg-surface"
                  >
                    <div class="flex items-center gap-3 min-w-0">
                      <svg lucideKeyRound class="w-4 h-4 text-icon-secondary shrink-0"></svg>
                      <div class="min-w-0">
                        <p class="text-sm font-medium text-text-primary truncate">
                          Passkey {{ i + 1 }}
                          <span class="font-mono text-xs text-text-tertiary ml-1.5"
                            >••••{{ passkey.credentialID.slice(-8) }}</span
                          >
                        </p>
                        <p class="text-xs text-text-tertiary mt-0.5">
                          {{
                            passkey.transports.length > 0
                              ? passkey.transports.join(', ')
                              : 'FIDO2 / WebAuthn'
                          }}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      (click)="removePasskey(passkey.id)"
                      [disabled]="removingPasskeyId() === passkey.id"
                      class="p-2 rounded-full text-icon-tertiary hover:text-icon-danger hover:bg-bg-danger-subtle transition-colors disabled:opacity-50"
                      [title]="'SETTINGS.REMOVE_PASSKEY' | translate"
                      [attr.aria-label]="'SETTINGS.REMOVE_PASSKEY' | translate"
                    >
                      <svg lucideTrash2 class="w-4 h-4"></svg>
                    </button>
                  </div>
                }
              </div>
            }

            @if (passkeySuccessMessage()) {
              <app-alert tone="success" [description]="passkeySuccessMessage()"></app-alert>
            }
            @if (passkeyErrorMessage() || passkeysError()) {
              <app-alert
                tone="danger"
                [description]="passkeyErrorMessage() || passkeysError()"
              ></app-alert>
            }
          </div>
        </section>

        <!-- Personalization & On-device ML Section -->
        <section
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
        >
          <div class="flex flex-wrap items-center justify-between gap-3 mb-6">
            <h2 class="text-heading-h2 font-medium text-text-primary flex items-center gap-2.5">
              <svg lucideSparkles class="w-5 h-5 text-icon-accent"></svg>
              <span>{{ 'SETTINGS.ML_TITLE' | translate }}</span>
            </h2>

            @if (modelStatus(); as ms) {
              <app-badge
                [label]="ms.isActive ? ('SETTINGS.ML_ACTIVE' | translate) : ('SETTINGS.ML_LEARNING' | translate)"
                [tone]="ms.isActive ? 'accent' : 'neutral'"
                [dot]="true"
              ></app-badge>
            }
          </div>

          <p class="text-body-sm text-text-secondary mb-4">
            {{ 'SETTINGS.ML_DESC' | translate }}
          </p>

          @if (modelStatus(); as ms) {
            <div class="grid grid-cols-2 gap-3 mb-5">
              <div class="rounded-xl border border-border-subtle bg-bg-field px-4 py-3">
                <span class="text-overline uppercase text-text-tertiary block">
                  {{ 'SETTINGS.ML_RELEVANT_SAMPLES' | translate }}
                </span>
                <span class="text-heading-h3 font-medium text-text-primary">{{ ms.relevantCount }}</span>
              </div>
              <div class="rounded-xl border border-border-subtle bg-bg-field px-4 py-3">
                <span class="text-overline uppercase text-text-tertiary block">
                  {{ 'SETTINGS.ML_CLICKBAIT_SAMPLES' | translate }}
                </span>
                <span class="text-heading-h3 font-medium text-text-primary">{{ ms.clickbaitCount }}</span>
              </div>
            </div>
          }

          <div class="divide-y divide-border-subtle">
            <app-setting-row
              [title]="'SETTINGS.ML_AUTO_SUMMARIZE' | translate"
              [description]="'SETTINGS.ML_AUTO_SUMMARIZE_DESC' | translate"
            >
              <app-toggle
                [checked]="autoSummarize()"
                [label]="'SETTINGS.ML_AUTO_SUMMARIZE' | translate"
                (checkedChange)="onToggleAutoSummarize($event)"
              ></app-toggle>
            </app-setting-row>

            <app-setting-row
              [title]="'SETTINGS.ML_HIDE_CLICKBAIT' | translate"
              [description]="'SETTINGS.ML_HIDE_CLICKBAIT_DESC' | translate"
            >
              <app-toggle
                [checked]="hideClickbait()"
                [label]="'SETTINGS.ML_HIDE_CLICKBAIT' | translate"
                (checkedChange)="onToggleHideClickbait($event)"
              ></app-toggle>
            </app-setting-row>

            <app-setting-row
              [title]="'SETTINGS.ML_RESET_TITLE' | translate"
              [description]="'SETTINGS.ML_RESET_DESC' | translate"
            >
              <app-button
                variant="danger"
                size="sm"
                [disabled]="resettingModel()"
                (click)="resetTasteModel()"
              >
                <svg lucideRotateCcw class="w-3.5 h-3.5"></svg>
                <span>{{ 'SETTINGS.ML_RESET_BTN' | translate }}</span>
              </app-button>
            </app-setting-row>
          </div>
        </section>

        <!-- Webhooks Section -->
        <app-webhooks-config></app-webhooks-config>

        <!-- Preferences Section -->
        <section
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
        >
          <h2 class="text-heading-h2 font-medium text-text-primary mb-6 flex items-center gap-2.5">
            <svg lucideSliders class="w-5 h-5 text-icon-secondary"></svg>
            <span>{{ 'SETTINGS.PREFERENCES_TITLE' | translate }}</span>
          </h2>

          <div class="divide-y divide-border-subtle">
            <app-setting-row
              [title]="'COMMON.LANGUAGE' | translate"
              [description]="'SETTINGS.LANGUAGE_DESC' | translate"
            >
              <div class="w-36">
                <app-select
                  [options]="languageOptions"
                  [value]="translateService.currentLang() || 'en'"
                  (valueChange)="onLangChange($event)"
                ></app-select>
              </div>
            </app-setting-row>

            <app-setting-row
              [title]="'SETTINGS.THEME_MODE' | translate"
              [description]="'SETTINGS.THEME_MODE_DESC' | translate"
            >
              <app-segmented
                [options]="themeOptions()"
                [value]="themeMode()"
                (valueChange)="onThemeModeChange($event)"
                [ariaLabel]="'SETTINGS.THEME_MODE' | translate"
              ></app-segmented>
            </app-setting-row>

            <app-setting-row
              [title]="'SETTINGS.OPEN_NEW_TAB' | translate"
              [description]="'SETTINGS.OPEN_NEW_TAB_DESC' | translate"
            >
              <app-toggle
                [checked]="openInNewTab()"
                [label]="'SETTINGS.OPEN_NEW_TAB' | translate"
                (checkedChange)="onToggleOpenInNewTab($event)"
              ></app-toggle>
            </app-setting-row>
          </div>
        </section>

        <!-- Admin Portal Link (Visible only for admins) -->
        @if (authService.isAdmin()) {
          <section
            class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
          >
            <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div class="flex items-center gap-3.5">
                <div
                  class="w-10 h-10 rounded-full bg-bg-accent-subtle text-icon-accent flex items-center justify-center shrink-0"
                >
                  <svg lucideServer class="w-5 h-5"></svg>
                </div>
                <div>
                  <h3 class="text-sm font-medium text-text-primary">
                    {{ 'ADMIN.TITLE' | translate }}
                  </h3>
                  <p class="text-xs text-text-secondary mt-0.5">
                    {{ 'SETTINGS.ADMIN_DESC' | translate }}
                  </p>
                </div>
              </div>

              <a routerLink="/admin">
                <app-button variant="secondary" size="md">
                  <span>{{ 'SETTINGS.OPEN_ADMIN' | translate }}</span>
                  <svg lucideArrowRight class="w-4 h-4"></svg>
                </app-button>
              </a>
            </div>
          </section>
        }
      </div>
    </div>
  `,
})
export class SettingsComponent implements OnInit {
  authService = inject(AuthService);
  translateService = inject(TranslateService);
  themeService = inject(ThemeService);
  private intelligenceService = inject(IntelligenceService, { optional: true });
  private toast = inject(ToastService, { optional: true });
  private fb = inject(FormBuilder);

  loading = signal(false);
  successMessage = signal('');
  errorMessage = signal('');

  passkeys = signal<PasskeyCredential[]>([]);
  passkeysLoading = signal(false);
  passkeysError = signal('');
  passkeySuccessMessage = signal('');
  passkeyErrorMessage = signal('');
  removingPasskeyId = signal<string | null>(null);

  modelStatus = signal<ModelStatus | null>(null);
  resettingModel = signal(false);

  themeMode = computed<ThemeMode>(() => this.themeService.themeMode?.() ?? 'system');
  openInNewTab = computed<boolean>(() => this.themeService.openInNewTab?.() ?? true);
  autoSummarize = computed<boolean>(() => this.themeService.autoSummarize?.() ?? true);
  hideClickbait = computed<boolean>(() => this.themeService.hideClickbait?.() ?? false);

  avatarName = computed(
    () =>
      this.profileForm.get('name')?.value ||
      this.authService.currentUser()?.name ||
      this.authService.currentUser()?.email ||
      'User',
  );

  themeOptions = computed<SegmentOption[]>(() => [
    { label: this.t('SETTINGS.SYSTEM', 'System'), value: 'system', icon: 'monitor' },
    { label: this.t('SETUP.LIGHT', 'Light'), value: 'light', icon: 'sun' },
    { label: this.t('SETUP.DARK', 'Dark'), value: 'dark', icon: 'moon' },
  ]);

  ngOnInit() {
    void this.loadPasskeys();
    void this.loadModelStatus();
  }

  languageOptions = [
    { label: 'English', value: 'en' },
    { label: 'Español', value: 'es' },
    { label: 'Português', value: 'pt' },
  ];

  profileForm = this.fb.group({
    name: [this.authService.currentUser()?.name || ''],
    email: [this.authService.currentUser()?.email || '', [Validators.required, Validators.email]],
  });

  onLangChange(lang: string) {
    this.translateService.use(lang);
    try {
      localStorage.setItem('lang', lang);
    } catch {
      /* ignore */
    }
  }

  onThemeModeChange(mode: ThemeMode) {
    if (this.themeService.setThemeMode) {
      this.themeService.setThemeMode(mode);
    } else if (mode === 'dark') {
      this.themeService.setDarkTheme?.();
    } else if (mode === 'light') {
      this.themeService.setLightTheme?.();
    }
  }

  onToggleOpenInNewTab(value: boolean) {
    this.themeService.setOpenInNewTab?.(value);
  }

  onToggleAutoSummarize(value: boolean) {
    this.themeService.setAutoSummarize?.(value);
  }

  onToggleHideClickbait(value: boolean) {
    this.themeService.setHideClickbait?.(value);
  }

  async loadModelStatus() {
    if (!this.intelligenceService?.getModelStatus) return;
    try {
      const status = await this.intelligenceService.getModelStatus();
      this.modelStatus.set(status);
    } catch {
      /* optional intelligence endpoint */
    }
  }

  async resetTasteModel() {
    if (!this.intelligenceService?.resetModel) return;
    this.resettingModel.set(true);
    try {
      await this.intelligenceService.resetModel();
      this.modelStatus.set({ relevantCount: 0, clickbaitCount: 0, isActive: false });
      this.toast?.success(this.t('SETTINGS.ML_RESET_SUCCESS', 'Taste model reset'));
    } catch {
      this.toast?.error(this.t('SETTINGS.ML_RESET_ERROR', 'Could not reset taste model'));
    } finally {
      this.resettingModel.set(false);
    }
  }

  async saveProfile() {
    if (this.profileForm.invalid) return;

    this.loading.set(true);
    this.successMessage.set('');
    this.errorMessage.set('');

    try {
      const { name, email } = this.profileForm.value;
      await this.authService.updateProfile(name!, email!);
      this.successMessage.set(this.t('SETTINGS.PROFILE_UPDATED', 'Profile updated successfully.'));
      this.profileForm.markAsPristine();
    } catch (err: any) {
      this.errorMessage.set(
        err.error?.message ||
          err.message ||
          this.t('SETTINGS.PROFILE_UPDATE_ERROR', 'Failed to update profile'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async loadPasskeys() {
    if (!this.authService.listPasskeys) return;
    this.passkeysLoading.set(true);
    this.passkeysError.set('');
    try {
      const items = await this.authService.listPasskeys();
      this.passkeys.set(items);
    } catch {
      this.passkeysError.set(this.t('SETTINGS.PASSKEYS_LOAD_ERROR', 'Failed to load registered passkeys.'));
    } finally {
      this.passkeysLoading.set(false);
    }
  }

  async setupPasskey() {
    this.passkeyErrorMessage.set('');
    this.passkeySuccessMessage.set('');

    try {
      await this.authService.registerPasskey();
      await this.loadPasskeys();
      this.passkeySuccessMessage.set(
        this.t('SETTINGS.PASSKEY_REGISTERED', 'Passkey registered successfully!'),
      );
    } catch (err: any) {
      this.passkeyErrorMessage.set(
        err.error?.message ||
          err.message ||
          this.t(
            'SETTINGS.PASSKEY_SETUP_ERROR',
            'Failed to setup passkey. Ensure your browser/device supports WebAuthn.',
          ),
      );
    }
  }

  async removePasskey(id: string) {
    this.passkeyErrorMessage.set('');
    this.passkeySuccessMessage.set('');
    this.removingPasskeyId.set(id);

    try {
      await this.authService.deletePasskey(id);
      this.passkeys.update((items) => items.filter((item) => item.id !== id));
      this.passkeySuccessMessage.set(
        this.t('SETTINGS.PASSKEY_REMOVED', 'Passkey removed successfully.'),
      );
    } catch (err: any) {
      this.passkeyErrorMessage.set(
        err.error?.message || err.message || this.t('SETTINGS.PASSKEY_REMOVE_ERROR', 'Failed to remove passkey.'),
      );
    } finally {
      this.removingPasskeyId.set(null);
    }
  }

  private t(key: string, fallback: string): string {
    const res = this.translateService.instant(key);
    return !res || res === key ? fallback : res;
  }
}
