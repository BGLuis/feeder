import { Component, computed, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { LucideBellRing, LucideExternalLink, LucideCheck } from '@lucide/angular';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { SelectableCardDirective } from './selectable-card.directive';
import { BadgeComponent } from '../atoms/badge.component';
import { ButtonComponent } from '../atoms/button.component';
import { ArticleItem } from '../../core/services/feeds.service';
import { API_BASE_URL } from '../../core/api.token';
import { buildSourceFaviconUrl } from '../../core/utils/source-favicon';

@Component({
  selector: 'app-update-notice-card',
  standalone: true,
  host: { class: 'block' },
  hostDirectives: [{ directive: SelectableCardDirective, inputs: ['article', 'selected'] }],
  imports: [
    CommonModule,
    TranslatePipe,
    LucideBellRing,
    LucideExternalLink,
    LucideCheck,
    SourceMarkComponent,
    BadgeComponent,
    ButtonComponent,
  ],
  template: `
    <article
      class="relative rounded-2xl border border-border-default bg-bg-surface p-6 hover:border-border-strong transition-all duration-base ease-standard group"
      [class.opacity-100]="!isRead()"
      [class.opacity-[0.64]]="isRead()"
    >
      <span
        class="absolute left-0 top-6 bottom-6 w-[3px] rounded-r bg-emerald-500 transition-transform duration-base ease-exit origin-top"
        [class.scale-y-0]="isRead()"
        [class.scale-y-100]="!isRead()"
      ></span>

      <div class="flex items-center gap-2.5 mb-3 flex-wrap">
        <app-source-mark
          [name]="sourceName()"
          [color]="brandColor()"
          [favicon]="faviconUrl()"
          size="md"
        ></app-source-mark>
        <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
        <span class="text-text-tertiary text-xs">•</span>
        <time class="text-xs text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
        <app-badge [label]="'NOTICE.BADGE' | translate" tone="warning" [dot]="true"></app-badge>

        <div class="ml-auto flex items-center gap-1">
          <button
            type="button"
            (click)="markRead.emit(article())"
            class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [class.text-icon-accent]="isRead()"
            [title]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
            [attr.aria-label]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
          >
            <svg lucideCheck class="w-4 h-4"></svg>
          </button>
        </div>
      </div>

      <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div class="min-w-0">
          <h2 class="text-editorial-headline-m font-serif leading-snug mb-1 flex items-center gap-2">
            <svg lucideBellRing class="w-4 h-4 text-text-warning shrink-0" aria-hidden="true"></svg>
            <span [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'">
              {{ article().title || ('NOTICE.TITLE' | translate) }}
            </span>
          </h2>
          <p class="text-body-sm text-text-secondary">
            {{ 'NOTICE.DESC' | translate }}
          </p>
        </div>

        <a
          [href]="targetUrl()"
          [target]="openInNewTab() ? '_blank' : '_self'"
          rel="noopener"
          (click)="onOpenSource()"
          class="shrink-0"
        >
          <app-button variant="secondary" size="sm">
            <span>{{ 'NOTICE.OPEN_SOURCE' | translate }}</span>
            <svg lucideExternalLink class="w-3.5 h-3.5"></svg>
          </app-button>
        </a>
      </div>
    </article>
  `,
})
export class UpdateNoticeCardComponent {
  private translate = inject(TranslateService, { optional: true });
  private apiBaseUrl = inject(API_BASE_URL, { optional: true }) ?? '/api';

  article = input.required<ArticleItem>();
  isRead = input<boolean>(false);
  brandColor = input<string | null | undefined>(null);
  openInNewTab = input<boolean>(true);

  openSource = output<ArticleItem>();
  markRead = output<ArticleItem>();

  sourceName = computed(() => this.article().source?.name || 'Source');
  targetUrl = computed(() => this.article().url || this.article().source?.url || '#');
  faviconUrl = computed(() =>
    buildSourceFaviconUrl(this.article().source?.url || this.article().url, this.apiBaseUrl),
  );

  formattedTime = computed(() => {
    const pub = this.article().publishedAt;
    if (!pub) return '';
    try {
      const d = new Date(pub);
      const diffSec = Math.round((d.getTime() - Date.now()) / 1000);
      const lang = this.translate?.getCurrentLang() || this.translate?.getFallbackLang() || 'en';
      const rtf = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' });
      const absSec = Math.abs(diffSec);
      if (absSec < 60) return rtf.format(diffSec, 'second');
      const diffMin = Math.round(diffSec / 60);
      if (Math.abs(diffMin) < 60) return rtf.format(diffMin, 'minute');
      const diffHr = Math.round(diffMin / 60);
      if (Math.abs(diffHr) < 24) return rtf.format(diffHr, 'hour');
      return rtf.format(Math.round(diffHr / 24), 'day');
    } catch {
      return '';
    }
  });

  onOpenSource() {
    this.openSource.emit(this.article());
  }
}
