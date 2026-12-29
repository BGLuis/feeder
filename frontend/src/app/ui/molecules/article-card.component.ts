import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  LucideBookmark,
  LucideExternalLink,
  LucideCircle,
  LucideCircleCheck,
  LucideNewspaper,
  LucideSparkles,
  LucideChevronDown,
  LucideChevronUp,
  LucideLayers,
  LucideThumbsUp,
  LucideAlertTriangle,
  LucideEye,
} from '@lucide/angular';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { SelectableCardDirective } from './selectable-card.directive';
import { ArticleFeedback } from '../../core/services/feeds.service';
import { API_BASE_URL } from '../../core/api.token';
import { buildSourceFaviconUrl } from '../../core/utils/source-favicon';

export type ArticleDensity = 'compact' | 'comfortable' | 'magazine';

@Component({
  selector: 'app-article-card',
  standalone: true,
  host: { class: 'block' },
  hostDirectives: [{ directive: SelectableCardDirective, inputs: ['article', 'selected'] }],
  imports: [
    CommonModule,
    TranslatePipe,
    LucideBookmark,
    LucideExternalLink,
    LucideCircle,
    LucideCircleCheck,
    LucideNewspaper,
    LucideSparkles,
    LucideChevronDown,
    LucideChevronUp,
    LucideLayers,
    LucideThumbsUp,
    LucideAlertTriangle,
    LucideEye,
    SourceMarkComponent,
  ],
  template: `
    <!-- COMPACT DENSITY -->
    @if (density() === 'compact') {
      <div
        class="relative flex items-center justify-between gap-3 px-4 py-3 border-b border-border-subtle last:border-b-0 hover:bg-bg-hover transition-colors duration-base ease-standard"
      >
        <span
          class="absolute left-0 top-[14px] h-6 w-[2px] rounded-[2px] bg-emerald-500 transition-transform duration-base ease-exit origin-top"
          [class.scale-y-0]="isRead()"
          [class.scale-y-100]="!isRead()"
        ></span>
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <app-source-mark
            [name]="sourceName()"
            [color]="brandColor()"
            [favicon]="sourceFavicon()"
            size="sm"
            [class.opacity-60]="isRead()"
          ></app-source-mark>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 text-xs text-text-tertiary mb-0.5 flex-wrap">
              <span class="font-medium text-text-secondary truncate">{{ sourceName() }}</span>
              <span>·</span>
              <time class="whitespace-nowrap">{{ formattedTime() }}</time>
              @if (clusterExtraCount() > 0 && article().clusterId) {
                <button
                  type="button"
                  (click)="openCluster.emit(article().clusterId)"
                  class="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-bg-info-subtle text-text-info text-[11px] font-medium hover:underline"
                >
                  <svg lucideLayers class="w-3 h-3" aria-hidden="true"></svg>
                  <span>{{ 'ARTICLE.CLUSTERED' | translate: { count: clusterExtraCount() } }}</span>
                </button>
              }
            </div>
            <h2 class="text-editorial-headline-s font-serif truncate">
              <a
                [href]="articleUrl()"
                [target]="openInNewTab() ? '_blank' : '_self'"
                rel="noopener"
                (click)="onOpen($event)"
                class="transition-colors hover:text-text-accent"
                [class.text-text-secondary]="isRead()"
                [class.font-normal]="isRead()"
                [class.text-text-primary]="!isRead()"
                [class.font-medium]="!isRead()"
              >
                {{ article().title }}
              </a>
            </h2>
          </div>
        </div>

        <div class="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            (click)="toggleSave.emit(article())"
            class="press w-7 h-7 flex items-center justify-center rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [class.text-icon-accent]="isSaved()"
            [title]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
            [attr.aria-label]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
          >
            <svg lucideBookmark class="w-4 h-4" [class.fill-current]="isSaved()"></svg>
          </button>
          <button
            type="button"
            (click)="markRead.emit(article())"
            class="press w-7 h-7 flex items-center justify-center rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [class.text-icon-accent]="isRead()"
            [title]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
            [attr.aria-label]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
          >
            @if (isRead()) {
              <svg lucideCircleCheck class="w-4 h-4"></svg>
            } @else {
              <svg lucideCircle class="w-4 h-4"></svg>
            }
          </button>
        </div>
      </div>
    } @else {
      <!-- COMFORTABLE & MAGAZINE DENSITIES -->
      <article
        class="relative rounded-2xl border border-border-default bg-bg-surface p-6 hover:-translate-y-0.5 hover:border-border-strong hover:shadow-elevation-2 transition-all duration-base ease-standard group flex flex-col gap-3"
      >
        <span
          class="absolute -left-px top-[23px] h-[40px] w-[3px] rounded-[2px] bg-emerald-500 transition-transform duration-base ease-exit origin-top"
          [class.scale-y-0]="isRead()"
          [class.scale-y-100]="!isRead()"
        ></span>

        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0 flex-wrap">
            <app-source-mark
              [name]="sourceName()"
              [color]="brandColor()"
              [favicon]="sourceFavicon()"
              size="md"
              [class.opacity-60]="isRead()"
            ></app-source-mark>
            <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
            <span class="text-text-tertiary text-xs">·</span>
            <time class="text-[13px] text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
          </div>

          <div class="flex items-center gap-0.5 shrink-0">
            <button
              type="button"
              (click)="toggleSave.emit(article())"
              class="press w-7 h-7 flex items-center justify-center rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [class.text-icon-accent]="isSaved()"
              [title]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
              [attr.aria-label]="isSaved() ? ('ARTICLE.REMOVE_SAVED' | translate) : ('ARTICLE.SAVE' | translate)"
            >
              <svg lucideBookmark class="w-4 h-4" [class.fill-current]="isSaved()"></svg>
            </button>
            <button
              type="button"
              (click)="markRead.emit(article())"
              class="press w-7 h-7 flex items-center justify-center rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [class.text-icon-accent]="isRead()"
              [title]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
              [attr.aria-label]="isRead() ? ('ARTICLE.MARK_UNREAD' | translate) : ('ARTICLE.MARK_READ' | translate)"
            >
              @if (isRead()) {
                <svg lucideCircleCheck class="w-4 h-4"></svg>
              } @else {
                <svg lucideCircle class="w-4 h-4"></svg>
              }
            </button>
            @if (!hasIntelligence()) {
              <button
                type="button"
                (click)="manualStripOpen.set(!manualStripOpen())"
                class="press w-7 h-7 flex items-center justify-center rounded-full text-icon-tertiary hover:text-icon-accent hover:bg-bg-hover opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all"
                [class.opacity-100]="manualStripOpen()"
                [class.text-icon-accent]="manualStripOpen()"
                [title]="'ARTICLE.EXTRACTIVE_SUMMARY' | translate"
                [attr.aria-label]="'ARTICLE.EXTRACTIVE_SUMMARY' | translate"
              >
                <svg lucideSparkles class="w-3.5 h-3.5"></svg>
              </button>
            }
          </div>
        </div>

        <h2
          class="font-serif leading-snug"
          [class.text-editorial-headline-l]="density() === 'magazine'"
          [class.text-editorial-headline-m]="density() !== 'magazine'"
        >
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="transition-colors hover:text-text-accent"
            [class.text-text-secondary]="isRead()"
            [class.font-normal]="isRead()"
            [class.text-text-primary]="!isRead()"
            [class.font-medium]="!isRead()"
          >
            {{ article().title }}
          </a>
        </h2>

        @if (density() === 'magazine') {
          <figure class="my-1 rounded-lg overflow-hidden border border-border-subtle bg-bg-muted aspect-video relative flex items-center justify-center">
            @if (article().imageUrl && !hasImageError()) {
              <img
                [src]="article().imageUrl"
                [alt]="article().title"
                (load)="imageLoaded.set(true)"
                (error)="onImageError()"
                loading="lazy"
                decoding="async"
                referrerpolicy="no-referrer"
                class="w-full h-full object-cover media-fade"
                [class.is-loaded]="imageLoaded()"
              />
            } @else {
              <div class="flex flex-col items-center justify-center text-icon-tertiary gap-2">
                <svg lucideNewspaper class="w-10 h-10 opacity-50"></svg>
              </div>
            }
          </figure>
        }

        @if (article().content) {
          <p
            class="text-body text-text-secondary leading-relaxed"
            [class.line-clamp-3]="density() === 'magazine'"
            [class.line-clamp-2]="density() !== 'magazine'"
          >
            {{ article().content }}
          </p>
        }

        <!-- Footer -->
        <div class="pt-3 border-t border-border-subtle flex items-center justify-between gap-2">
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="inline-flex items-center gap-1 text-xs font-medium text-text-accent hover:underline"
          >
            <span>{{ 'ARTICLE.READ_FULL_POST' | translate }}</span>
            <svg lucideExternalLink class="w-3.5 h-3.5" aria-hidden="true"></svg>
          </a>

          <span class="text-[13px] text-text-tertiary whitespace-nowrap">
            {{ 'ARTICLE.MIN_READ' | translate: { minutes: readingMinutes() } }}
          </span>
        </div>
      </article>

      <!-- Detached Intelligence Strip (Figma 55:3484) -->
      @if (hasIntelligence() || manualStripOpen()) {
        <div class="mt-2 rounded-2xl bg-bg-field border border-border-default px-[18px] py-3.5 flex flex-col gap-2.5">
          @if (summaryLines().length > 0 || (clusterExtraCount() > 0 && article().clusterId)) {
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2">
                <span class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-text-accent">
                  <svg lucideSparkles class="w-3.5 h-3.5 text-icon-accent shrink-0" aria-hidden="true"></svg>
                  <span>{{ 'ARTICLE.EXTRACTIVE_SUMMARY' | translate }}</span>
                </span>
                @if (clusterExtraCount() > 0 && article().clusterId) {
                  <button
                    type="button"
                    (click)="openCluster.emit(article().clusterId)"
                    class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-bg-info-subtle text-text-info text-xs font-medium hover:underline"
                  >
                    <svg lucideLayers class="w-3 h-3" aria-hidden="true"></svg>
                    <span>{{ 'ARTICLE.CLUSTERED' | translate: { count: clusterExtraCount() } }}</span>
                  </button>
                }
              </div>

              @if (summaryLines().length > 1) {
                <button
                  type="button"
                  (click)="summaryExpanded.set(!summaryExpanded())"
                  class="text-xs text-text-tertiary hover:text-text-primary inline-flex items-center gap-1"
                  [attr.aria-expanded]="summaryExpanded()"
                >
                  @if (summaryExpanded()) {
                    <svg lucideChevronUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
                  } @else {
                    <svg lucideChevronDown class="w-3.5 h-3.5" aria-hidden="true"></svg>
                  }
                </button>
              }
            </div>
          }

          @if (summaryLines().length > 0) {
            <p class="text-[13px] leading-5 text-text-secondary">
              "{{ summaryLines()[0] }}"
            </p>
            @if (summaryExpanded() && summaryLines().length > 1) {
              <ul class="space-y-1 text-[13px] text-text-secondary list-disc pl-4">
                @for (line of summaryLines().slice(1); track $index) {
                  <li>{{ line }}</li>
                }
              </ul>
            }
          }

          <div class="flex flex-wrap items-center justify-between gap-2">
            @if (autoTags().length > 0 || entities().length > 0) {
              <div class="flex flex-wrap items-center gap-1.5">
                @for (tag of autoTags(); track tag) {
                  <span class="inline-flex items-center px-2 py-0.5 rounded-sm bg-bg-muted text-text-secondary text-xs font-medium">
                    #{{ tag }}
                  </span>
                }
                @for (ent of entities(); track ent.text + ent.label) {
                  <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm bg-bg-muted text-text-secondary text-xs font-medium">
                    <span class="font-mono text-[11px] text-text-tertiary">{{ ent.label }}:</span>
                    <span>{{ ent.text }}</span>
                  </span>
                }
              </div>
            }

            <div class="ml-auto flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                (click)="emitFeedback('RELEVANT')"
                class="press inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium shadow-elevation-1 transition-colors"
                [class.bg-bg-accent-subtle]="effectiveFeedback() === 'RELEVANT'"
                [class.border-border-accent]="effectiveFeedback() === 'RELEVANT'"
                [class.text-text-accent]="effectiveFeedback() === 'RELEVANT'"
                [class.bg-bg-surface]="effectiveFeedback() !== 'RELEVANT'"
                [class.border-border-default]="effectiveFeedback() !== 'RELEVANT'"
                [class.text-text-primary]="effectiveFeedback() !== 'RELEVANT'"
                [class.hover:bg-bg-hover]="effectiveFeedback() !== 'RELEVANT'"
                [attr.aria-pressed]="effectiveFeedback() === 'RELEVANT'"
              >
                <svg lucideThumbsUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
                <span>{{ 'ARTICLE.RELEVANT' | translate }}</span>
              </button>

              <button
                type="button"
                (click)="emitFeedback('CLICKBAIT')"
                class="press inline-flex items-center gap-1.5 h-8 px-3 rounded-full border text-xs font-medium shadow-elevation-1 transition-colors"
                [class.bg-bg-danger-subtle]="effectiveFeedback() === 'CLICKBAIT'"
                [class.border-border-danger]="effectiveFeedback() === 'CLICKBAIT'"
                [class.text-text-danger]="effectiveFeedback() === 'CLICKBAIT'"
                [class.bg-bg-surface]="effectiveFeedback() !== 'CLICKBAIT'"
                [class.border-border-default]="effectiveFeedback() !== 'CLICKBAIT'"
                [class.text-text-primary]="effectiveFeedback() !== 'CLICKBAIT'"
                [class.hover:bg-bg-danger-subtle]="effectiveFeedback() !== 'CLICKBAIT'"
                [attr.aria-pressed]="effectiveFeedback() === 'CLICKBAIT'"
              >
                <svg lucideAlertTriangle class="w-3.5 h-3.5" aria-hidden="true"></svg>
                <span>{{ 'ARTICLE.CLICKBAIT' | translate }}</span>
              </button>

              <button
                type="button"
                (click)="watchDiff.emit(article())"
                class="press inline-flex items-center gap-1.5 h-8 px-3 rounded-full border border-border-default bg-bg-surface text-xs font-medium text-text-primary shadow-elevation-1 hover:bg-bg-hover transition-colors"
              >
                <svg lucideEye class="w-3.5 h-3.5" aria-hidden="true"></svg>
                <span>{{ 'ARTICLE.WATCH_DIFF' | translate }}</span>
              </button>
            </div>
          </div>
        </div>
      }
    }
  `,
})
export class ArticleCardComponent {
  private translate = inject(TranslateService, { optional: true });
  private apiBaseUrl = inject(API_BASE_URL, { optional: true }) ?? '/api';

  article = input.required<any>();
  density = input<ArticleDensity>('comfortable');
  isRead = input<boolean>(false);
  isSaved = input<boolean>(false);
  brandColor = input<string | null | undefined>(null);
  feedback = input<ArticleFeedback | undefined>(undefined);
  openInNewTab = input<boolean>(true);

  hasImageError = signal<boolean>(false);
  imageLoaded = signal<boolean>(false);
  summaryExpanded = signal<boolean>(false);
  manualStripOpen = signal<boolean>(false);

  onImageError() {
    this.hasImageError.set(true);
  }

  markRead = output<any>();
  toggleSave = output<any>();
  openLink = output<any>();
  feedbackChange = output<{ article: any; feedback: ArticleFeedback }>();
  watchDiff = output<any>();
  openCluster = output<string>();

  articleUrl = computed(() => this.article().url || this.article().link || '#');
  sourceName = computed(() => this.article().source?.name || 'Feed');
  sourceFavicon = computed(() =>
    buildSourceFaviconUrl(this.article().source?.url || this.article().url, this.apiBaseUrl),
  );

  effectiveFeedback = computed<ArticleFeedback>(() => {
    const explicit = this.feedback();
    if (explicit !== undefined) return explicit;
    return (this.article().feedback as ArticleFeedback) ?? null;
  });

  readingMinutes = computed(() => {
    const text = `${this.article().title || ''} ${this.article().content || ''}`.trim();
    if (!text) return 1;
    const words = text.split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.ceil(words / 200));
  });

  summaryLines = computed<string[]>(() => {
    const s = this.article().extractiveSummary;
    return Array.isArray(s) ? s.filter((x: unknown) => typeof x === 'string' && x.length > 0) : [];
  });

  autoTags = computed<string[]>(() => {
    const t = this.article().autoTags;
    return Array.isArray(t) ? t.slice(0, 5) : [];
  });

  entities = computed<Array<{ text: string; label: string }>>(() => {
    const e = this.article().entities;
    return Array.isArray(e) ? e.slice(0, 6) : [];
  });

  clusterExtraCount = computed(() => {
    const count = Number(this.article().clusterCount ?? 0);
    return count > 1 ? count - 1 : 0;
  });

  hasIntelligence = computed(
    () =>
      this.summaryLines().length > 0 ||
      this.autoTags().length > 0 ||
      this.entities().length > 0 ||
      (this.clusterExtraCount() > 0 && Boolean(this.article().clusterId)),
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
      const diffDay = Math.round(diffHr / 24);
      return rtf.format(diffDay, 'day');
    } catch {
      return '';
    }
  });

  emitFeedback(kind: 'RELEVANT' | 'CLICKBAIT') {
    const next: ArticleFeedback = this.effectiveFeedback() === kind ? null : kind;
    this.feedbackChange.emit({ article: this.article(), feedback: next });
  }

  onOpen(_e: MouseEvent) {
    this.openLink.emit(this.article());
  }
}
