import { Component } from '@angular/core';

@Component({
  selector: 'app-auth-layout',
  standalone: true,
  template: `
    <div class="min-h-screen w-full flex items-center justify-center bg-bg-canvas text-text-primary overflow-hidden relative font-sans">
      <!-- Subtle top emerald radial glow matching Figma auth screens -->
      <div
        aria-hidden="true"
        class="pointer-events-none absolute inset-x-0 -top-24 h-[420px] opacity-80"
        style="background: radial-gradient(60% 70% at 50% 0%, rgba(16, 185, 129, 0.14) 0%, transparent 72%);"
      ></div>
      <div class="relative z-10 w-full p-4 sm:p-6">
        <ng-content></ng-content>
      </div>
    </div>
  `,
})
export class AuthLayoutComponent {}
