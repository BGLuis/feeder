import { Component, computed, inject, input, output, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import {
  LucideBookmark,
  LucideExternalLink,
  LucideCheck,
  LucideNewspaper,
  LucideClock,
  LucideSparkles,
  LucideChevronDown,
  LucideChevronUp,
  LucideLayers,
  LucideThumbsUp,
  LucideAlertTriangle,
  LucideEye,
  LucideArrowRight,
} from '@lucide/angular';
import { SourceMarkComponent } from '../atoms/source-mark.component';
import { ArticleFeedback } from '../../core/services/feeds.service';

export type ArticleDensity = 'compact' | 'comfortable' | 'magazine';

@Component({
  selector: 'app-article-card',
  standalone: true,
  imports: [
    CommonModule,
    TranslatePipe,
    LucideBookmark,
    LucideExternalLink,
    LucideCheck,
    LucideNewspaper,
    LucideClock,
    LucideSparkles,
    LucideChevronDown,
    LucideChevronUp,
    LucideLayers,
    LucideThumbsUp,
    LucideAlertTriangle,
    LucideEye,
    LucideArrowRight,
    SourceMarkComponent,
  ],
  template: `
    <!-- COMPACT DENSITY -->
    @if (density() === 'compact') {
      <div
        class="relative flex items-center justify-between gap-3 px-4 py-3 border-b border-border-subtle last:border-b-0 hover:bg-bg-hover transition-all duration-base ease-standard"
        [class.opacity-100]="!isRead()"
        [class.opacity-[0.64]]="isRead()"
      >
        <span
          class="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-emerald-500 transition-transform duration-base ease-exit origin-top"
          [class.scale-y-0]="isRead()"
          [class.scale-y-100]="!isRead()"
        ></span>
        <div class="flex items-center gap-3 min-w-0 flex-1">
          <app-source-mark
            [name]="sourceName()"
            [color]="brandColor()"
            size="sm"
          ></app-source-mark>
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 text-xs text-text-tertiary mb-0.5 flex-wrap">
              <span class="font-medium text-text-secondary truncate">{{ sourceName() }}</span>
              <span>·</span>
              <time class="whitespace-nowrap">{{ formattedTime() }}</time>
              <span>·</span>
              <span class="whitespace-nowrap">{{ 'ARTICLE.MIN_READ' | translate: { minutes: readingMinutes() } }}</span>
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
            <a
              [href]="articleUrl()"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              (click)="onOpen($event)"
              class="block text-editorial-headline-s font-serif truncate transition-colors hover:text-text-accent"
              [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'"
            >
              {{ article().title }}
            </a>
          </div>
        </div>

        <div class="flex items-center gap-1 shrink-0">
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
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
            [title]="'ARTICLE.OPEN_EXTERNAL' | translate"
            [attr.aria-label]="'ARTICLE.OPEN_EXTERNAL' | translate"
          >
            <svg lucideExternalLink class="w-4 h-4"></svg>
          </a>
        </div>
      </div>
    }

    <!-- COMFORTABLE DENSITY -->
    @if (density() === 'comfortable') {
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
          <app-source-mark
            [name]="sourceName()"
            [color]="brandColor()"
            size="md"
          ></app-source-mark>
          <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
          <span class="text-text-tertiary text-xs">•</span>
          <time class="text-xs text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
          <span class="text-text-tertiary text-xs">•</span>
          <span class="inline-flex items-center gap-1 text-xs text-text-tertiary whitespace-nowrap">
            <svg lucideClock class="w-3 h-3" aria-hidden="true"></svg>
            {{ 'ARTICLE.MIN_READ' | translate: { minutes: readingMinutes() } }}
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

          <div class="ml-auto flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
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
            <a
              [href]="articleUrl()"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              (click)="onOpen($event)"
              class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [title]="'ARTICLE.OPEN_EXTERNAL' | translate"
              [attr.aria-label]="'ARTICLE.OPEN_EXTERNAL' | translate"
            >
              <svg lucideExternalLink class="w-4 h-4"></svg>
            </a>
          </div>
        </div>

        <h2 class="text-editorial-headline-m font-serif leading-snug mb-2">
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="transition-colors hover:text-text-accent"
            [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'"
          >
            {{ article().title }}
          </a>
        </h2>

        @if (article().content) {
          <p class="text-body-sm text-text-secondary line-clamp-2 leading-relaxed">
            {{ article().content }}
          </p>
        }

        @if (summaryLines().length > 0) {
          <div class="mt-3 rounded-xl bg-bg-muted border border-border-subtle px-3.5 py-2.5">
            <button
              type="button"
              (click)="summaryExpanded.set(!summaryExpanded())"
              class="w-full flex items-center justify-between gap-2 text-xs font-medium text-text-secondary hover:text-text-primary"
            >
              <span class="inline-flex items-center gap-1.5">
                <svg lucideSparkles class="w-3.5 h-3.5 text-icon-accent" aria-hidden="true"></svg>
                <span>{{ 'ARTICLE.EXTRACTIVE_SUMMARY' | translate }}</span>
              </span>
              @if (summaryExpanded()) {
                <svg lucideChevronUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
              } @else {
                <svg lucideChevronDown class="w-3.5 h-3.5" aria-hidden="true"></svg>
              }
            </button>
            @if (summaryExpanded()) {
              <ul class="mt-2 space-y-1 text-xs text-text-secondary list-disc pl-4">
                @for (line of summaryLines(); track $index) {
                  <li>{{ line }}</li>
                }
              </ul>
            }
          </div>
        }

        @if (autoTags().length > 0 || entities().length > 0) {
          <div class="mt-3 flex flex-wrap items-center gap-1.5">
            @for (tag of autoTags(); track tag) {
              <span class="inline-flex items-center px-2 py-0.5 rounded-full bg-bg-muted text-text-secondary text-[11px] font-medium">
                #{{ tag }}
              </span>
            }
            @for (ent of entities(); track ent.text + ent.label) {
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-bg-accent-subtle text-text-accent text-[11px] font-medium">
                <span>{{ ent.text }}</span>
                <span class="text-[10px] opacity-75 font-mono">{{ ent.label }}</span>
              </span>
            }
          </div>
        }

        <!-- Footer actions -->
        <div class="mt-4 pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2">
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="inline-flex items-center gap-1.5 text-xs font-medium text-text-accent hover:underline"
          >
            <span>{{ 'ARTICLE.READ_FULL_POST' | translate }}</span>
            <svg lucideArrowRight class="w-3.5 h-3.5" aria-hidden="true"></svg>
          </a>

          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              (click)="emitFeedback('RELEVANT')"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
              [class]="
                effectiveFeedback() === 'RELEVANT'
                  ? 'bg-bg-accent-subtle text-text-accent'
                  : 'text-text-tertiary hover:text-text-primary hover:bg-bg-hover'
              "
              [attr.aria-pressed]="effectiveFeedback() === 'RELEVANT'"
            >
              <svg lucideThumbsUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.RELEVANT' | translate }}</span>
            </button>

            <button
              type="button"
              (click)="emitFeedback('CLICKBAIT')"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
              [class]="
                effectiveFeedback() === 'CLICKBAIT'
                  ? 'bg-bg-danger-subtle text-text-danger'
                  : 'text-text-tertiary hover:text-text-danger hover:bg-bg-danger-subtle'
              "
              [attr.aria-pressed]="effectiveFeedback() === 'CLICKBAIT'"
            >
              <svg lucideAlertTriangle class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.CLICKBAIT' | translate }}</span>
            </button>

            <button
              type="button"
              (click)="watchDiff.emit(article())"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
            >
              <svg lucideEye class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.WATCH_DIFF' | translate }}</span>
            </button>
          </div>
        </div>
      </article>
    }

    <!-- MAGAZINE DENSITY -->
    @if (density() === 'magazine') {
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

        <div class="flex items-center gap-2.5 mb-4 flex-wrap">
          <app-source-mark
            [name]="sourceName()"
            [color]="brandColor()"
            size="md"
          ></app-source-mark>
          <span class="text-sm font-medium text-text-secondary truncate">{{ sourceName() }}</span>
          <span class="text-text-tertiary text-xs">•</span>
          <time class="text-xs text-text-tertiary whitespace-nowrap">{{ formattedTime() }}</time>
          <span class="text-text-tertiary text-xs">•</span>
          <span class="inline-flex items-center gap-1 text-xs text-text-tertiary whitespace-nowrap">
            <svg lucideClock class="w-3 h-3" aria-hidden="true"></svg>
            {{ 'ARTICLE.MIN_READ' | translate: { minutes: readingMinutes() } }}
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

          <div class="ml-auto flex items-center gap-1 opacity-70 group-hover:opacity-100 transition-opacity">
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
            <a
              [href]="articleUrl()"
              [target]="openInNewTab() ? '_blank' : '_self'"
              rel="noopener"
              (click)="onOpen($event)"
              class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
              [title]="'ARTICLE.OPEN_EXTERNAL' | translate"
              [attr.aria-label]="'ARTICLE.OPEN_EXTERNAL' | translate"
            >
              <svg lucideExternalLink class="w-4 h-4"></svg>
            </a>
          </div>
        </div>

        <figure class="mb-5 rounded-xl overflow-hidden border border-border-default bg-bg-muted aspect-video relative flex items-center justify-center">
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

        <h2 class="text-editorial-headline-l font-serif leading-snug mb-3">
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="transition-colors hover:text-text-accent"
            [class]="isRead() ? 'text-text-secondary font-normal' : 'text-text-primary font-medium'"
          >
            {{ article().title }}
          </a>
        </h2>

        @if (article().content) {
          <p class="text-body text-text-secondary line-clamp-3 leading-relaxed">
            {{ article().content }}
          </p>
        }

        @if (summaryLines().length > 0) {
          <div class="mt-4 rounded-xl bg-bg-muted border border-border-subtle px-4 py-3">
            <button
              type="button"
              (click)="summaryExpanded.set(!summaryExpanded())"
              class="w-full flex items-center justify-between gap-2 text-xs font-medium text-text-secondary hover:text-text-primary"
            >
              <span class="inline-flex items-center gap-1.5">
                <svg lucideSparkles class="w-3.5 h-3.5 text-icon-accent" aria-hidden="true"></svg>
                <span>{{ 'ARTICLE.EXTRACTIVE_SUMMARY' | translate }}</span>
              </span>
              @if (summaryExpanded()) {
                <svg lucideChevronUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
              } @else {
                <svg lucideChevronDown class="w-3.5 h-3.5" aria-hidden="true"></svg>
              }
            </button>
            @if (summaryExpanded()) {
              <ul class="mt-2 space-y-1 text-xs text-text-secondary list-disc pl-4">
                @for (line of summaryLines(); track $index) {
                  <li>{{ line }}</li>
                }
              </ul>
            }
          </div>
        }

        @if (autoTags().length > 0 || entities().length > 0) {
          <div class="mt-3 flex flex-wrap items-center gap-1.5">
            @for (tag of autoTags(); track tag) {
              <span class="inline-flex items-center px-2 py-0.5 rounded-full bg-bg-muted text-text-secondary text-[11px] font-medium">
                #{{ tag }}
              </span>
            }
            @for (ent of entities(); track ent.text + ent.label) {
              <span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-bg-accent-subtle text-text-accent text-[11px] font-medium">
                <span>{{ ent.text }}</span>
                <span class="text-[10px] opacity-75 font-mono">{{ ent.label }}</span>
              </span>
            }
          </div>
        }

        <!-- Footer actions -->
        <div class="mt-4 pt-3 border-t border-border-subtle flex flex-wrap items-center justify-between gap-2">
          <a
            [href]="articleUrl()"
            [target]="openInNewTab() ? '_blank' : '_self'"
            rel="noopener"
            (click)="onOpen($event)"
            class="inline-flex items-center gap-1.5 text-xs font-medium text-text-accent hover:underline"
          >
            <span>{{ 'ARTICLE.READ_FULL_POST' | translate }}</span>
            <svg lucideArrowRight class="w-3.5 h-3.5" aria-hidden="true"></svg>
          </a>

          <div class="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              (click)="emitFeedback('RELEVANT')"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
              [class]="
                effectiveFeedback() === 'RELEVANT'
                  ? 'bg-bg-accent-subtle text-text-accent'
                  : 'text-text-tertiary hover:text-text-primary hover:bg-bg-hover'
              "
              [attr.aria-pressed]="effectiveFeedback() === 'RELEVANT'"
            >
              <svg lucideThumbsUp class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.RELEVANT' | translate }}</span>
            </button>

            <button
              type="button"
              (click)="emitFeedback('CLICKBAIT')"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium transition-colors"
              [class]="
                effectiveFeedback() === 'CLICKBAIT'
                  ? 'bg-bg-danger-subtle text-text-danger'
                  : 'text-text-tertiary hover:text-text-danger hover:bg-bg-danger-subtle'
              "
              [attr.aria-pressed]="effectiveFeedback() === 'CLICKBAIT'"
            >
              <svg lucideAlertTriangle class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.CLICKBAIT' | translate }}</span>
            </button>

            <button
              type="button"
              (click)="watchDiff.emit(article())"
              class="press inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium text-text-secondary hover:text-text-primary hover:bg-bg-hover transition-colors"
            >
              <svg lucideEye class="w-3.5 h-3.5" aria-hidden="true"></svg>
              <span>{{ 'ARTICLE.WATCH_DIFF' | translate }}</span>
            </button>
          </div>
        </div>
      </article>
    }
  `,
})
export class ArticleCardComponent {
  private translate = inject(TranslateService, { optional: true });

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
    this.markRead.emit(this.article());
    this.openLink.emit(this.article());
  }
}
