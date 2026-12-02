import { Component, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AuthLayoutComponent } from '../ui/templates/auth-layout.component';
import { AuthService } from '../core/auth.service';
import { FormsModule } from '@angular/forms';
import { ButtonComponent } from '../ui/atoms/button.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';

@Component({
  selector: 'app-register',
  standalone: true,
  imports: [
    AuthLayoutComponent,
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
                {{ 'AUTH.REGISTER_TITLE' | translate }}
              </h1>
              <p class="text-body text-text-secondary mt-2">
                {{ 'AUTH.REGISTER_SUBTITLE' | translate }}
              </p>
            </div>

            <form (ngSubmit)="onRegister()" class="space-y-5">
              <div class="space-y-1.5 text-left">
                <label for="register-email" class="text-label text-text-primary block">
                  {{ 'AUTH.EMAIL' | translate }}
                </label>
                <input
                  id="register-email"
                  type="email"
                  name="email"
                  placeholder="name@example.com"
                  [ngModel]="email()"
                  (ngModelChange)="email.set($event)"
                  class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-sm"
                />
              </div>

              <div class="space-y-1.5 text-left">
                <label for="register-password" class="text-label text-text-primary block">
                  {{ 'AUTH.PASSWORD' | translate }}
                </label>
                <input
                  id="register-password"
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
                  [disabled]="loading() || !email() || !password()"
                  variant="primary"
                  size="lg"
                  customClass="w-full"
                >
                  @if (loading()) {
                    <span
                      class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin"
                    ></span>
                  }
                  {{ 'AUTH.SIGN_UP' | translate }}
                </app-button>
              </div>
            </form>

            <p class="text-center text-body-sm text-text-secondary mt-8">
              {{ 'AUTH.HAVE_ACCOUNT' | translate }}
              <a
                routerLink="/login"
                class="text-text-accent hover:underline font-medium transition-colors ml-1"
                >{{ 'AUTH.SIGN_IN' | translate }}</a
              >
            </p>
          </div>
        </div>
      </div>
    </app-auth-layout>
  `,
})
export class RegisterComponent {
  private authService = inject(AuthService);
  private router = inject(Router);
  private translate = inject(TranslateService);

  email = signal('');
  password = signal('');
  errorMessage = signal('');
  loading = signal(false);

  async onRegister() {
    this.errorMessage.set('');
    this.loading.set(true);
    try {
      await this.authService.register(this.email(), this.password());
      this.router.navigate(['/']);
    } catch {
      this.errorMessage.set(
        this.t('AUTH.REGISTER_FAILED', 'Failed to create account. Email might be in use.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  private t(key: string, fallback: string): string {
    const res = this.translate.instant(key);
    return !res || res === key ? fallback : res;
  }
}
