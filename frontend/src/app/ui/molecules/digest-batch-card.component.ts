import { Component, computed, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  LucideLayers,
  LucideArrowRight,
  LucideExternalLink,
} from '@lucide/angular';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { SelectableCardDirective } from './selectable-card.directive';
import { BadgeComponent } from '../atoms/badge.component';
import { ArticleItem, BatchItem } from '../../core/services/feeds.service';
import { API_BASE_URL } from '../../core/api.token';
import { buildSourceFaviconUrl } from '../../core/utils/source-favicon';

@Component({
  selector: 'app-digest-batch-card',
  standalone: true,
  host: { class: 'block' },
  hostDirectives: [{ directive: SelectableCardDirective, inputs: ['article', 'selected'] }],
  imports: [
    CommonModule,
    TranslatePipe,
    LucideLayers,
    LucideArrowRight,
    LucideExternalLink,
    SourceMarkComponent,
    BadgeComponent,
  ],
  template: `
    <article
      class="relative rounded-2xl border border-border-default bg-bg-surface px-6 py-5 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-elevation-2 transition-all duration-base ease-standard group"
    >
      <span
        class="absolute -left-px top-[23px] h-[40px] w-[3px] rounded-[2px] bg-emerald-500 transition-transform duration-base ease-exit origin-top"
        [class.scale-y-0]="isRead()"
        [class.scale-y-100]="!isRead()"
      ></span>

      <div class="flex items-center gap-2.5 mb-3 flex-wrap">
        <app-source-mark
          [name]="sourceName()"
          [color]="brandColor()"
          [favicon]="faviconUrl()"
          size="md"
          [class.opacity-60]="isRead()"
        ></app-source-mark>
        <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
        <span class="text-text-tertiary text-xs">·</span>
        <time class="text-[13px] text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
        <app-badge [label]="'DIGEST.BADGE' | translate" tone="accent" [dot]="true"></app-badge>

        <svg lucideLayers class="ml-auto w-4 h-4 text-icon-tertiary shrink-0" aria-hidden="true"></svg>
      </div>

      <h2 class="text-editorial-headline-m font-serif leading-snug mb-3">
        <span [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'">
          {{ article().title }}
        </span>
      </h2>

      @if (previewItems().length > 0) {
        <div class="flex flex-wrap gap-2 mb-3">
          @for (item of previewItems(); track item.url + $index) {
            <a
              [href]="item.url"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              class="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-bg-muted text-xs font-medium text-text-secondary hover:text-text-primary transition-colors max-w-full"
            >
              <span class="truncate max-w-[220px]">{{ item.title }}</span>
              <svg lucideExternalLink class="w-3 h-3 text-icon-tertiary shrink-0" aria-hidden="true"></svg>
            </a>
          }
          @if (remainingCount() > 0) {
            <span class="inline-flex items-center px-2 py-0.5 rounded-sm bg-bg-accent-subtle text-xs font-medium text-text-accent">
              +{{ remainingCount() }}
            </span>
          }
        </div>
      }

      <div class="pt-3 border-t border-border-subtle flex items-center justify-between gap-3">
        <button
          type="button"
          (click)="viewAll.emit(article())"
          class="inline-flex items-center gap-1 text-xs font-medium text-text-accent hover:underline"
        >
          <span>{{ 'DIGEST.VIEW_ALL' | translate: { count: totalItems() } }}</span>
          <svg lucideArrowRight class="w-3.5 h-3.5" aria-hidden="true"></svg>
        </button>

        <span class="text-[13px] text-text-tertiary">
          {{ 'DIGEST.ITEMS_COUNT' | translate: { count: totalItems() } }}
        </span>
      </div>
    </article>
  `,
})
export class DigestBatchCardComponent {
  private translate = inject(TranslateService, { optional: true });
  private apiBaseUrl = inject(API_BASE_URL, { optional: true }) ?? '/api';

  article = input.required<ArticleItem>();
  isRead = input<boolean>(false);
  isSaved = input<boolean>(false);
  brandColor = input<string | null | undefined>(null);
  openInNewTab = input<boolean>(true);

  viewAll = output<ArticleItem>();
  markRead = output<ArticleItem>();
  toggleSave = output<ArticleItem>();

  sourceName = computed(() => this.article().source?.name || 'Feed');
  faviconUrl = computed(() =>
    buildSourceFaviconUrl(this.article().source?.url || this.article().url, this.apiBaseUrl),
  );
  batchItems = computed<BatchItem[]>(() => this.article().batchItems || []);
  totalItems = computed(() => this.batchItems().length);
  previewItems = computed(() => this.batchItems().slice(0, 4));
  remainingCount = computed(() => Math.max(0, this.totalItems() - 4));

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
}
