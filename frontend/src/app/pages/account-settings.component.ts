import { Component, OnInit, inject, signal } from '@angular/core';
import { FormBuilder, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { LucideLock } from '@lucide/angular';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { AccountProfile, AuthService } from '../core/auth.service';
import { ButtonComponent } from '../ui/atoms/button.component';
import { InputComponent } from '../ui/atoms/input.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';
import { ModalComponent } from '../ui/organisms/modal.component';

@Component({
  selector: 'app-account-settings',
  standalone: true,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    TranslatePipe,
    LucideLock,
    AlertComponent,
    ButtonComponent,
    InputComponent,
    ModalComponent,
    SettingRowComponent,
  ],
  template: `
    <section
      class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
    >
      <h2 class="text-heading-h2 font-medium text-text-primary mb-6 flex items-center gap-2.5">
        <svg lucideLock class="w-5 h-5 text-icon-secondary"></svg>
        <span>{{ 'SETTINGS.ACCOUNT_ACCESS_TITLE' | translate }}</span>
      </h2>

      <div class="flex flex-col gap-4">
        @if (loadError()) {
          <app-alert tone="danger" [description]="loadError()"></app-alert>
        }

        @if (profile()?.hasPassword) {
          <form
            [formGroup]="passwordForm"
            (ngSubmit)="changePassword()"
            class="flex flex-col gap-5 pb-4 border-b border-border-subtle"
          >
            <div class="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <app-input
                inputId="account-current-password"
                type="password"
                formControlName="current"
                autocomplete="current-password"
                [label]="'SETTINGS.CURRENT_PASSWORD' | translate"
              ></app-input>
              <app-input
                inputId="account-new-password"
                type="password"
                formControlName="next"
                autocomplete="new-password"
                [label]="'SETTINGS.NEW_PASSWORD' | translate"
                [helperText]="'SETTINGS.NEW_PASSWORD_HINT' | translate"
              ></app-input>
            </div>

            <div class="flex justify-end">
              <app-button type="submit" [disabled]="passwordForm.invalid || changingPassword()">
                {{ 'SETTINGS.CHANGE_PASSWORD' | translate }}
              </app-button>
            </div>

            @if (passwordSuccess()) {
              <app-alert tone="success" [description]="passwordSuccess()"></app-alert>
            }
            @if (passwordError()) {
              <app-alert tone="danger" [description]="passwordError()"></app-alert>
            }
          </form>
        }

        <app-setting-row
          [title]="'SETTINGS.DELETE_ACCOUNT' | translate"
          [description]="'SETTINGS.DELETE_ACCOUNT_DESC' | translate"
        >
          <app-button
            id="account-delete-open"
            variant="danger"
            size="sm"
            [disabled]="!profile()"
            (click)="openDelete()"
          >
            {{ 'SETTINGS.DELETE_ACCOUNT' | translate }}
          </app-button>
        </app-setting-row>
      </div>
    </section>

    <app-modal
      [open]="deleteOpen()"
      [title]="'SETTINGS.DELETE_ACCOUNT' | translate"
      (close)="closeDelete()"
    >
      <form (ngSubmit)="deleteAccount()" class="flex flex-col gap-5">
        <p class="text-body-sm text-text-secondary leading-relaxed">
          {{ 'SETTINGS.DELETE_ACCOUNT_WARNING' | translate }}
        </p>

        @if (profile()?.hasPassword) {
          <app-input
            inputId="account-delete-password"
            type="password"
            name="deletePassword"
            autocomplete="current-password"
            [label]="'SETTINGS.CURRENT_PASSWORD' | translate"
            [ngModel]="deletePassword()"
            (ngModelChange)="deletePassword.set($event)"
          ></app-input>
        } @else {
          <p class="text-body-sm text-text-secondary">
            {{ 'SETTINGS.DELETE_ACCOUNT_PASSKEY' | translate }}
          </p>
        }

        @if (deleteError()) {
          <app-alert tone="danger" [description]="deleteError()"></app-alert>
        }
      </form>

      <div footer class="flex items-center gap-2">
        <app-button variant="ghost" (click)="closeDelete()">
          {{ 'COMMON.CANCEL' | translate }}
        </app-button>
        <app-button
          id="account-delete-confirm"
          variant="danger"
          [disabled]="!canDelete()"
          (click)="deleteAccount()"
        >
          {{ 'SETTINGS.DELETE_ACCOUNT' | translate }}
        </app-button>
      </div>
    </app-modal>
  `,
})
export class AccountSettingsComponent implements OnInit {
  private authService = inject(AuthService);
  private router = inject(Router);
  private translate = inject(TranslateService);
  private fb = inject(FormBuilder);

  profile = signal<AccountProfile | null>(null);
  loadError = signal('');

  passwordForm = this.fb.nonNullable.group({
    current: ['', Validators.required],
    next: ['', [Validators.required, Validators.minLength(10), Validators.maxLength(128)]],
  });
  changingPassword = signal(false);
  passwordSuccess = signal('');
  passwordError = signal('');

  deleteOpen = signal(false);
  deletePassword = signal('');
  deleting = signal(false);
  deleteError = signal('');

  async ngOnInit() {
    try {
      this.profile.set(await this.authService.getProfile());
    } catch {
      this.loadError.set(this.translate.instant('SETTINGS.ACCOUNT_LOAD_ERROR'));
    }
  }

  async changePassword() {
    if (this.passwordForm.invalid || this.changingPassword()) return;
    this.changingPassword.set(true);
    this.passwordSuccess.set('');
    this.passwordError.set('');

    try {
      const { current, next } = this.passwordForm.getRawValue();
      await this.authService.changePassword(current, next);
      this.passwordForm.reset();
      this.passwordSuccess.set(this.translate.instant('SETTINGS.PASSWORD_CHANGED'));
    } catch (err: any) {
      this.passwordError.set(
        await this.errorText(err, 'SETTINGS.WRONG_PASSWORD', 'SETTINGS.PASSWORD_CHANGE_ERROR'),
      );
    } finally {
      this.changingPassword.set(false);
    }
  }

  openDelete() {
    if (!this.profile()) return;
    this.deletePassword.set('');
    this.deleteError.set('');
    this.deleteOpen.set(true);
  }

  closeDelete() {
    this.deleteOpen.set(false);
  }

  canDelete(): boolean {
    return !this.deleting() && (!this.profile()?.hasPassword || !!this.deletePassword());
  }

  async deleteAccount() {
    const profile = this.profile();
    if (!profile || !this.canDelete()) return;
    this.deleting.set(true);
    this.deleteError.set('');

    try {
      if (profile.hasPassword) {
        await this.authService.deleteAccountWithPassword(this.deletePassword());
      } else {
        await this.authService.deleteAccountWithPasskey();
      }
      await this.router.navigate(['/login']);
    } catch (err: any) {
      this.deleteError.set(
        await this.errorText(
          err,
          profile.hasPassword ? 'SETTINGS.WRONG_PASSWORD' : 'AUTH.PASSKEY_FAILED',
          'SETTINGS.DELETE_ACCOUNT_ERROR',
        ),
      );
    } finally {
      this.deleting.set(false);
    }
  }

  private async errorText(err: any, refusedKey: string, fallbackKey: string): Promise<string> {
    if (err.status === 401) {
      // An expired session gets the same 401 here. This request tells them
      // apart: when it is refused too, the interceptor ends the session.
      await this.authService.getProfile().catch(() => undefined);
      return this.translate.instant(refusedKey);
    }
    return err.error?.message || err.message || this.translate.instant(fallbackKey);
  }
}
