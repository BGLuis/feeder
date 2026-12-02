import { Component, computed, inject, input } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import {
  LucideLayoutDashboard,
  LucideNewspaper,
  LucidePlus,
  LucideSettings,
} from '@lucide/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { FeedsService } from '../../core/services/feeds.service';

@Component({
  selector: 'app-bottom-nav',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    TranslatePipe,
    LucideLayoutDashboard,
    LucideNewspaper,
    LucidePlus,
    LucideSettings,
  ],
  template: `
    <nav
      class="md:hidden fixed bottom-0 inset-x-0 z-40 h-16 bg-bg-surface border-t border-border-default flex items-center justify-around px-2 pb-[env(safe-area-inset-bottom)]"
    >
      <a
        routerLink="/"
        [routerLinkActiveOptions]="{ exact: true }"
        routerLinkActive="text-text-primary font-medium"
        class="press flex flex-col items-center justify-center flex-1 h-full py-1 text-text-tertiary hover:text-text-secondary transition-colors"
      >
        <svg lucideLayoutDashboard class="w-5 h-5 mb-0.5"></svg>
        <span class="text-[10px] tracking-tight leading-none">{{ 'NAV.DASHBOARD' | translate }}</span>
      </a>

      <a
        routerLink="/reader"
        routerLinkActive="text-text-primary font-medium"
        class="press relative flex flex-col items-center justify-center flex-1 h-full py-1 text-text-tertiary hover:text-text-secondary transition-colors"
      >
        <div class="relative">
          <svg lucideNewspaper class="w-5 h-5 mb-0.5"></svg>
          @if (effectiveUnread() > 0) {
            <span
              class="absolute -top-1 -right-2.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-bg-accent px-1 text-[9px] font-semibold text-white leading-none"
            >
              {{ effectiveUnread() > 99 ? '99+' : effectiveUnread() }}
            </span>
          }
        </div>
        <span class="text-[10px] tracking-tight leading-none">{{ 'NAV.TIMELINE' | translate }}</span>
      </a>

      <a
        routerLink="/discover"
        routerLinkActive="text-text-primary font-medium"
        class="press flex flex-col items-center justify-center flex-1 h-full py-1 text-text-tertiary hover:text-text-secondary transition-colors"
      >
        <svg lucidePlus class="w-5 h-5 mb-0.5"></svg>
        <span class="text-[10px] tracking-tight leading-none">{{ 'NAV.DISCOVER' | translate }}</span>
      </a>

      <a
        routerLink="/settings"
        routerLinkActive="text-text-primary font-medium"
        class="press flex flex-col items-center justify-center flex-1 h-full py-1 text-text-tertiary hover:text-text-secondary transition-colors"
      >
        <svg lucideSettings class="w-5 h-5 mb-0.5"></svg>
        <span class="text-[10px] tracking-tight leading-none">{{ 'NAV.SETTINGS' | translate }}</span>
      </a>
    </nav>
  `,
})
export class BottomNavComponent {
  private feedsService = inject(FeedsService, { optional: true });
  unreadCount = input<number | undefined>(undefined);

  effectiveUnread = computed(() => {
    const explicit = this.unreadCount();
    if (explicit !== undefined) return explicit;
    return this.feedsService?.stats?.()?.unreadCount ?? 0;
  });
}
