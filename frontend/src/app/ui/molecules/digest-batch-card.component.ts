import { Component, computed, inject, input, output } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import {
  LucideLayers,
  LucideArrowRight,
  LucideCheck,
  LucideBookmark,
  LucideExternalLink,
} from '@lucide/angular';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { BadgeComponent } from '../atoms/badge.component';
import { ButtonComponent } from '../atoms/button.component';
import { ArticleItem, BatchItem } from '../../core/services/feeds.service';

@Component({
  selector: 'app-digest-batch-card',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    LucideLayers,
    LucideArrowRight,
    LucideCheck,
    LucideBookmark,
    LucideExternalLink,
    SourceMarkComponent,
    BadgeComponent,
    ButtonComponent,
  ],
  template: `
    <article
      class="relative rounded-2xl border border-border-default bg-bg-surface p-6 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-elevation-2 transition-all duration-base ease-standard group"
      [class.opacity-100]="!isRead()"
      [class.opacity-[0.64]]="isRead()"
    >
      <span
        class="absolute left-0 top-6 bottom-6 w-[3px] rounded-r bg-emerald-500 transition-transform duration-base ease-exit origin-top"
        [class.scale-y-0]="isRead()"
        [class.scale-y-100]="!isRead()"
      ></span>

      <div class="flex items-center gap-2.5 mb-3 flex-wrap">
        <app-source-mark [name]="sourceName()" [color]="brandColor()" size="md"></app-source-mark>
        <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
        <span class="text-text-tertiary text-xs">•</span>
        <time class="text-xs text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
        <app-badge [label]="'DIGEST.BADGE' | translate" tone="info" [dot]="true"></app-badge>

        <div class="ml-auto flex items-center gap-1 opacity-80 group-hover:opacity-100 transition-opacity">
          <button
            type="button"
            (click)="toggleSave.emit(article())"
            class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [class.text-icon-accent]="isSaved()"
            [title]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
            [attr.aria-label]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
          >
            <svg lucideBookmark class="w-4 h-4" [class.fill-current]="isSaved()"></svg>
          </button>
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

      <h2 class="text-editorial-headline-m font-serif leading-snug mb-3 flex items-center gap-2">
        <svg lucideLayers class="w-4 h-4 text-icon-accent shrink-0" aria-hidden="true"></svg>
        <span [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'">
          {{ article().title }}
        </span>
      </h2>

      @if (previewItems().length > 0) {
        <div class="flex flex-wrap gap-2 mb-4">
          @for (item of previewItems(); track item.url + $index) {
            <a
              [href]="item.url"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-bg-muted border border-border-subtle text-xs text-text-secondary hover:text-text-primary hover:border-border-strong transition-colors max-w-full"
            >
              <span class="truncate max-w-[220px]">{{ item.title }}</span>
              <svg lucideExternalLink class="w-3 h-3 text-icon-tertiary shrink-0" aria-hidden="true"></svg>
            </a>
          }
          @if (remainingCount() > 0) {
            <span class="inline-flex items-center px-2.5 py-1.5 rounded-lg bg-bg-muted text-xs text-text-tertiary">
              +{{ remainingCount() }}
            </span>
          }
        </div>
      }

      <div class="pt-3 border-t border-border-subtle flex items-center justify-between gap-3">
        <span class="text-xs text-text-tertiary">
          {{ 'DIGEST.ITEMS_COUNT' | translate: { count: totalItems() } }}
        </span>

        <app-button variant="secondary" size="sm" (click)="viewAll.emit(article())">
          <span>{{ 'DIGEST.VIEW_ALL' | translate: { count: totalItems() } }}</span>
          <svg lucideArrowRight class="w-3.5 h-3.5"></svg>
        </app-button>
      </div>
    </article>
  `,
})
export class DigestBatchCardComponent {
  private translate = inject(TranslateService, { optional: true });

  article = input.required<ArticleItem>();
  isRead = input<boolean>(false);
  isSaved = input<boolean>(false);
  brandColor = input<string | null | undefined>(null);
  openInNewTab = input<boolean>(true);

  viewAll = output<ArticleItem>();
  markRead = output<ArticleItem>();
  toggleSave = output<ArticleItem>();

  sourceName = computed(() => this.article().source?.name || 'Feed');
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
