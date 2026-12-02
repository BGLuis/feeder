import { Component, inject, signal } from '@angular/core';
import { Router, ActivatedRoute, RouterLink } from '@angular/router';
import { AuthLayoutComponent } from '../ui/templates/auth-layout.component';
import { LucideFingerprint } from '@lucide/angular';
import { AuthService } from '../core/auth.service';
import { FormsModule } from '@angular/forms';
import { ButtonComponent } from '../ui/atoms/button.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    AuthLayoutComponent,
    LucideFingerprint,
    FormsModule,
    RouterLink,
    ButtonComponent,
    AlertComponent,
    TranslatePipe,
  ],
  template: `
    <app-auth-layout>
      <div class="w-full max-w-md mx-auto">
        <div
          class="bg-bg-surface rounded-2xl shadow-elevation-2 border border-border-default p-8 md:p-10 relative overflow-hidden"
        >
          <div class="relative z-10">
            <div class="text-center mb-8">
              <h1 class="text-editorial-headline-l font-serif text-text-primary">
                Feeder
              </h1>
              <p class="text-body text-text-secondary mt-2">
                {{ 'AUTH.LOGIN_SUBTITLE' | translate }}
              </p>
            </div>

            <form (ngSubmit)="onLogin()" class="space-y-5">
              <div class="space-y-1.5 text-left">
                <label for="login-email" class="text-label text-text-primary block">
                  {{ 'AUTH.EMAIL' | translate }}
                </label>
                <input
                  id="login-email"
                  type="email"
                  name="email"
                  placeholder="name@example.com"
                  [ngModel]="email()"
                  (ngModelChange)="email.set($event)"
                  class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-sm"
                />
              </div>

              <div class="space-y-1.5 text-left">
                <label for="login-password" class="text-label text-text-primary block">
                  {{ 'AUTH.PASSWORD' | translate }}
                </label>
                <input
                  id="login-password"
                  type="password"
                  name="password"
                  placeholder="••••••••"
                  [ngModel]="password()"
                  (ngModelChange)="password.set($event)"
                  class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-sm"
                />
              </div>

              @if (errorMessage()) {
                <app-alert tone="danger" [description]="errorMessage()"></app-alert>
              }

              <div class="pt-2">
                <app-button
                  type="submit"
                  [disabled]="loading()"
                  variant="primary"
                  size="lg"
                  customClass="w-full"
                >
                  @if (loading()) {
                    <span
                      class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"
                    ></span>
                  }
                  {{ 'AUTH.SIGN_IN' | translate }}
                </app-button>
              </div>
            </form>

            <div class="my-6 flex items-center gap-4">
              <div class="h-px bg-border-subtle flex-1"></div>
              <span class="text-overline uppercase text-text-tertiary font-semibold">
                {{ 'AUTH.OR_CONTINUE_WITH' | translate }}
              </span>
              <div class="h-px bg-border-subtle flex-1"></div>
            </div>

            <app-button
              (click)="onLoginWithPasskey()"
              [disabled]="loading()"
              variant="secondary"
              size="lg"
              customClass="w-full"
            >
              <svg lucideFingerprint class="w-5 h-5 text-icon-secondary"></svg>
              <span>{{ 'AUTH.PASSKEY' | translate }}</span>
            </app-button>

            <p class="text-center text-body-sm text-text-secondary mt-8">
              {{ 'AUTH.NO_ACCOUNT' | translate }}
              <a
                routerLink="/register"
                class="text-text-accent hover:underline font-medium transition-colors ml-1"
                >{{ 'AUTH.SIGN_UP' | translate }}</a
              >
            </p>
          </div>
        </div>
      </div>
    </app-auth-layout>
  `,
})
export class LoginComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  private translate = inject(TranslateService);

  email = signal('');
  password = signal('');
  errorMessage = signal('');
  loading = signal(false);

  private navigateAfterLogin() {
    const returnUrl = this.route.snapshot.queryParams['returnUrl'] || '/';
    this.router.navigateByUrl(returnUrl);
  }

  async onLogin() {
    this.errorMessage.set('');
    this.loading.set(true);
    try {
      await this.authService.login(this.email(), this.password());
      this.navigateAfterLogin();
    } catch {
      this.errorMessage.set(
        this.t('AUTH.INVALID_CREDENTIALS', 'Invalid credentials. Please try again.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async onLoginWithPasskey() {
    this.errorMessage.set('');
    this.loading.set(true);
    try {
      const email = this.email().trim() || undefined;
      await this.authService.loginWithPasskey(email);
      this.navigateAfterLogin();
    } catch {
      this.errorMessage.set(this.t('AUTH.PASSKEY_FAILED', 'Passkey authentication failed.'));
    } finally {
      this.loading.set(false);
    }
  }

  private t(key: string, fallback: string): string {
    const res = this.translate.instant(key);
    return !res || res === key ? fallback : res;
  }
}
