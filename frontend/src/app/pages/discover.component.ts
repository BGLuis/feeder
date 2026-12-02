import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import {
  LucideArrowRight,
  LucideBell,
  LucideCode,
  LucideExternalLink,
  LucideFlaskConical,
  LucideGlobe,
  LucideLayers,
  LucideLock,
  LucideNewspaper,
  LucideRss,
} from '@lucide/angular';
import {
  ApiConfig,
  DeliveryMode,
  FeedsService,
  FeedSubscriptionPayload,
  SourceType,
  TestSourcePayload,
  TestSourceResponse,
} from '../core/services/feeds.service';
import { ToastService } from '../core/services/toast.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { CodeEditorComponent, CodeTemplate } from '../ui/atoms/code-editor.component';
import { SegmentedComponent, SegmentOption } from '../ui/atoms/segmented.component';
import { TagComponent } from '../ui/atoms/tag.component';
import { ToggleComponent } from '../ui/atoms/toggle.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { PageHeaderComponent } from '../ui/molecules/page-header.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';

interface DeliveryOption {
  value: DeliveryMode;
  title: string;
  description: string;
}

@Component({
  selector: 'app-discover',
  standalone: true,
  imports: [
    ReactiveFormsModule,
    LucideArrowRight,
    LucideBell,
    LucideCode,
    LucideExternalLink,
    LucideFlaskConical,
    LucideGlobe,
    LucideLayers,
    LucideLock,
    LucideNewspaper,
    LucideRss,
    BadgeComponent,
    CodeEditorComponent,
    PageHeaderComponent,
    SettingRowComponent,
    AlertComponent,
    ButtonComponent,
    SegmentedComponent,
    TagComponent,
    ToggleComponent,
  ],
  template: `
    <div class="max-w-6xl mx-auto">
      <app-page-header
        title="Add source"
        subtitle="Subscribe to an RSS/Atom feed, HTML scrape target, or JSON API. All data is processed privately."
      ></app-page-header>

      <div class="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px] gap-6 items-start">
        <!-- Left column: Source Configuration Form -->
        <div
          class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8"
        >
          <form [formGroup]="form" (ngSubmit)="onSubmit()" class="flex flex-col gap-6">
            <!-- 3-tab Source Mode Selector -->
            <div class="flex flex-col gap-2">
              <span class="text-label text-text-primary">Source type</span>
              <div
                role="tablist"
                aria-label="Source mode"
                class="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-bg-muted border border-border-subtle"
              >
                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="sourceType() === 'RSS'"
                  (click)="setSourceType('RSS')"
                  class="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-all focus-visible:outline-none focus-visible:shadow-focus-ring"
                  [class]="
                    sourceType() === 'RSS'
                      ? 'bg-bg-surface text-text-primary shadow-elevation-1'
                      : 'text-text-secondary hover:text-text-primary'
                  "
                >
                  <svg lucideRss class="w-4 h-4 shrink-0"></svg>
                  <span>RSS / Atom</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="sourceType() === 'SCRAPE'"
                  (click)="setSourceType('SCRAPE')"
                  class="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-all focus-visible:outline-none focus-visible:shadow-focus-ring"
                  [class]="
                    sourceType() === 'SCRAPE'
                      ? 'bg-bg-surface text-text-primary shadow-elevation-1'
                      : 'text-text-secondary hover:text-text-primary'
                  "
                >
                  <svg lucideCode class="w-4 h-4 shrink-0"></svg>
                  <span>HTML Scrape</span>
                </button>

                <button
                  type="button"
                  role="tab"
                  [attr.aria-selected]="sourceType() === 'API'"
                  (click)="setSourceType('API')"
                  class="flex items-center justify-center gap-2 rounded-lg px-3 py-2 text-xs sm:text-sm font-medium transition-all focus-visible:outline-none focus-visible:shadow-focus-ring"
                  [class]="
                    sourceType() === 'API'
                      ? 'bg-bg-surface text-text-primary shadow-elevation-1'
                      : 'text-text-secondary hover:text-text-primary'
                  "
                >
                  <svg lucideGlobe class="w-4 h-4 shrink-0"></svg>
                  <span>API (JSON)</span>
                </button>
              </div>
            </div>

            <!-- URL -->
            <div class="flex flex-col gap-1.5">
              <label class="text-label text-text-primary" for="url">
                {{ urlLabel() }}
              </label>
              <input
                id="url"
                type="url"
                formControlName="url"
                [placeholder]="urlPlaceholder()"
                class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-sm font-mono"
              />
            </div>

            <!-- Optional Name -->
            <div class="flex flex-col gap-1.5">
              <label class="text-label text-text-primary" for="name">
                Source Name
                <span class="text-text-tertiary font-normal text-xs ml-1"
                  >(Optional — auto-detected if blank)</span
                >
              </label>
              <input
                id="name"
                type="text"
                formControlName="name"
                placeholder="Derived from feed title or hostname"
                class="w-full h-11 px-3.5 bg-bg-field border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-sm"
              />
            </div>

            <!-- Tags -->
            <div class="flex flex-col gap-1.5">
              <label for="discover-tags-input" class="text-label text-text-primary">
                Tags
                <span class="text-text-tertiary font-normal text-xs ml-1"
                  >(Press Enter or Comma)</span
                >
              </label>
              <div
                class="flex flex-wrap items-center gap-2 p-2 bg-bg-field border border-border-default rounded-lg focus-within:border-border-focus focus-within:shadow-focus-ring transition-colors min-h-[48px]"
              >
                @for (tag of currentTags(); track tag) {
                  <app-tag
                    [label]="tag"
                    tone="accent"
                    [removable]="true"
                    (remove)="removeTag(tag)"
                  ></app-tag>
                }
                <input
                  id="discover-tags-input"
                  type="text"
                  #tagInput
                  (keydown.enter)="
                    $event.preventDefault(); addTag(tagInput.value); tagInput.value = ''
                  "
                  (keydown.comma)="
                    $event.preventDefault(); addTag(tagInput.value); tagInput.value = ''
                  "
                  (blur)="addTag(tagInput.value); tagInput.value = ''"
                  placeholder="tech, engineering, release-notes..."
                  class="flex-1 min-w-[140px] bg-transparent border-none focus:outline-none text-text-primary placeholder:text-text-tertiary text-sm px-2 py-1"
                />
              </div>
            </div>

            <!-- Mode-specific: HTML Scrape Selectors -->
            @if (sourceType() === 'SCRAPE') {
              <div class="flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2">
                  <label class="text-label text-text-primary" for="selectors">
                    HTML Selectors
                    <span class="text-text-tertiary font-normal text-xs ml-1"
                      >(CSS + &#64;attr or JS script)</span
                    >
                  </label>
                  <span class="text-mono-sm font-mono text-text-tertiary"
                    >url / imageUrl / &#64;attr</span
                  >
                </div>
                <app-code-editor
                  title="HTML Selectors (JSON)"
                  language="json"
                  height="220px"
                  [code]="form.get('selectors')?.value || ''"
                  [templates]="selectorTemplates"
                  (codeChange)="onSelectorsChange($event)"
                ></app-code-editor>
              </div>
            }

            <!-- Mode-specific: API (JSON) Configuration -->
            @if (sourceType() === 'API') {
              <div
                class="flex flex-col gap-5 p-4 sm:p-5 rounded-xl bg-bg-field border border-border-default"
              >
                <div class="flex items-center justify-between gap-3">
                  <div>
                    <h3 class="text-label text-text-primary">API Request & JSON Mapping</h3>
                    <p class="text-xs text-text-secondary mt-0.5">
                      Fetch JSON endpoints and map fields using dot-notation paths.
                    </p>
                  </div>
                  <app-segmented
                    [options]="httpMethodOptions"
                    [value]="apiMethod()"
                    (valueChange)="setApiMethod($event)"
                    ariaLabel="HTTP method"
                  ></app-segmented>
                </div>

                <!-- Encrypted Headers JSON -->
                <div class="flex flex-col gap-1.5">
                  <label
                    class="text-label text-text-primary flex items-center gap-1.5"
                    for="apiHeaders"
                  >
                    <svg lucideLock class="w-3.5 h-3.5 text-icon-accent"></svg>
                    <span>Encrypted Headers JSON</span>
                    <span class="text-text-tertiary font-normal text-xs">(Optional)</span>
                  </label>
                  <textarea
                    id="apiHeaders"
                    formControlName="apiHeaders"
                    rows="2"
                    placeholder='{"Authorization": "Bearer ..."}'
                    class="w-full p-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-xs font-mono"
                  ></textarea>
                  <span class="text-xs text-text-tertiary">
                    Headers are encrypted at rest before storage and never returned in API
                    responses.
                  </span>
                </div>

                <!-- Optional Request Body (primarily POST) -->
                @if (apiMethod() === 'POST') {
                  <div class="flex flex-col gap-1.5">
                    <label class="text-label text-text-primary" for="apiBody">
                      Request Body JSON
                      <span class="text-text-tertiary font-normal text-xs ml-1">(Optional)</span>
                    </label>
                    <textarea
                      id="apiBody"
                      formControlName="apiBody"
                      rows="3"
                      placeholder='{"limit": 25, "filter": "published"}'
                      class="w-full p-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary focus:outline-none focus:border-border-focus focus:shadow-focus-ring transition-colors text-xs font-mono"
                    ></textarea>
                  </div>
                }

                <!-- JSON Mapping Editor -->
                <div class="flex flex-col gap-3">
                  <span class="text-label text-text-primary">JSON Field Mapping</span>
                  <div class="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="itemsPath"
                        >itemsPath</label
                      >
                      <input
                        id="itemsPath"
                        type="text"
                        formControlName="itemsPath"
                        placeholder="data.items"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="idPath"
                        >idPath</label
                      >
                      <input
                        id="idPath"
                        type="text"
                        formControlName="idPath"
                        placeholder="id"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="titlePath"
                        >titlePath</label
                      >
                      <input
                        id="titlePath"
                        type="text"
                        formControlName="titlePath"
                        placeholder="title"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="urlPath"
                        >urlPath</label
                      >
                      <input
                        id="urlPath"
                        type="text"
                        formControlName="urlPath"
                        placeholder="url"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1 sm:col-span-2">
                      <label class="text-xs font-medium text-text-secondary" for="urlTemplate"
                        >urlTemplate</label
                      >
                      <input
                        id="urlTemplate"
                        type="text"
                        formControlName="urlTemplate"
                        [placeholder]="'https://example.com/posts/{{id}}'"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="contentPath"
                        >contentPath</label
                      >
                      <input
                        id="contentPath"
                        type="text"
                        formControlName="contentPath"
                        placeholder="summary"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1">
                      <label class="text-xs font-medium text-text-secondary" for="imagePath"
                        >imagePath</label
                      >
                      <input
                        id="imagePath"
                        type="text"
                        formControlName="imagePath"
                        placeholder="cover.url"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                    <div class="flex flex-col gap-1 sm:col-span-2">
                      <label class="text-xs font-medium text-text-secondary" for="datePath"
                        >datePath</label
                      >
                      <input
                        id="datePath"
                        type="text"
                        formControlName="datePath"
                        placeholder="published_at"
                        class="h-10 px-3 bg-bg-surface border border-border-default rounded-lg text-text-primary placeholder:text-text-tertiary text-xs font-mono focus:outline-none focus:border-border-focus focus:shadow-focus-ring"
                      />
                    </div>
                  </div>
                </div>
              </div>
            }

            <!-- 3-way Delivery Mode Selector -->
            <div class="flex flex-col gap-2">
              <span class="text-label text-text-primary">Delivery mode</span>
              <div
                role="radiogroup"
                aria-label="Delivery mode"
                class="grid grid-cols-1 sm:grid-cols-3 gap-3"
              >
                @for (opt of deliveryOptions; track opt.value) {
                  <button
                    type="button"
                    role="radio"
                    [attr.aria-checked]="deliveryMode() === opt.value"
                    (click)="setDeliveryMode(opt.value)"
                    class="text-left p-3.5 rounded-xl border transition-all flex flex-col gap-1.5 focus-visible:outline-none focus-visible:shadow-focus-ring"
                    [class]="
                      deliveryMode() === opt.value
                        ? 'border-border-accent bg-bg-accent-subtle text-text-primary shadow-elevation-1'
                        : 'border-border-default bg-bg-field text-text-secondary hover:bg-bg-hover hover:text-text-primary'
                    "
                  >
                    <div class="flex items-center justify-between gap-2">
                      <span class="text-sm font-medium text-text-primary">{{ opt.title }}</span>
                      @if (opt.value === 'INDIVIDUAL') {
                        <svg lucideNewspaper class="w-4 h-4 text-icon-secondary shrink-0"></svg>
                      } @else if (opt.value === 'DIGEST') {
                        <svg lucideLayers class="w-4 h-4 text-icon-secondary shrink-0"></svg>
                      } @else {
                        <svg lucideBell class="w-4 h-4 text-icon-accent shrink-0"></svg>
                      }
                    </div>
                    <p class="text-xs leading-relaxed text-text-secondary">
                      {{ opt.description }}
                    </p>
                  </button>
                }
              </div>

              @if (deliveryMode() === 'NOTICE') {
                <app-alert
                  tone="info"
                  title="Notice only — no item list parsed or grouped"
                  description="Feeder will NOT parse, store, or group the 30–300 items on this source. It checks for page/feed changes via hash and creates a single update notice when new content is detected."
                ></app-alert>
              }
            </div>

            <!-- Private Feed Setting -->
            <app-setting-row
              title="Private Feed"
              description="Requires authentication or contains sensitive data"
            >
              <app-toggle
                [checked]="form.get('isPrivate')?.value || false"
                label="Toggle private feed"
                (checkedChange)="form.patchValue({ isPrivate: $event })"
              ></app-toggle>
            </app-setting-row>

            @if (error()) {
              <app-alert tone="danger" [description]="error()!"></app-alert>
            }

            <div class="pt-2 flex flex-wrap items-center justify-between gap-3">
              <app-button
                (click)="onTestSource()"
                [disabled]="form.get('url')?.invalid || testing()"
                variant="secondary"
                size="lg"
              >
                <svg lucideFlaskConical class="w-4 h-4"></svg>
                <span>{{ testing() ? 'Testing...' : 'Test & Preview' }}</span>
              </app-button>

              <app-button
                (click)="onSubmit()"
                [disabled]="form.invalid || loading()"
                variant="primary"
                size="lg"
              >
                @if (loading()) {
                  <span
                    class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1.5"
                  ></span>
                  Subscribing...
                } @else {
                  <span>Subscribe Source</span>
                  <svg lucideArrowRight class="w-4 h-4"></svg>
                }
              </app-button>
            </div>
          </form>
        </div>

        <!-- Right column: Live Preview Panel -->
        <aside
          class="lg:sticky lg:top-6 bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 flex flex-col gap-4"
          aria-label="Live preview"
        >
          <div class="flex items-center justify-between gap-3">
            <div>
              <h2 class="text-heading-h3 font-medium text-text-primary">Live preview</h2>
              <p class="text-xs text-text-secondary mt-0.5">
                Inspect parsed items before subscribing.
              </p>
            </div>
            @if (preview(); as res) {
              <app-badge
                [tone]="res.ok ? 'accent' : 'danger'"
                [dot]="true"
                [label]="res.ok ? 'HTTP ' + res.status + ' · ' + res.latencyMs + 'ms' : 'Failed'"
              ></app-badge>
            }
          </div>

          @if (testing()) {
            <div class="py-10 flex flex-col items-center justify-center gap-3 text-center">
              <span
                class="w-6 h-6 border-2 border-border-default border-t-text-primary rounded-full animate-spin"
              ></span>
              <p class="text-sm text-text-secondary">Fetching and parsing source...</p>
            </div>
          } @else if (preview(); as res) {
            @if (!res.ok) {
              <app-alert
                tone="danger"
                [title]="'Preview failed (HTTP ' + (res.status || 'ERR') + ')'"
                [description]="res.error || 'Could not parse source with the current settings.'"
              ></app-alert>
            } @else {
              @if (res.feedTitle) {
                <div
                  class="flex items-center justify-between gap-2 p-3 rounded-xl bg-bg-field border border-border-subtle"
                >
                  <div class="min-w-0">
                    <span class="text-overline uppercase text-text-tertiary block"
                      >Detected title</span
                    >
                    <span class="text-sm font-medium text-text-primary truncate block">{{
                      res.feedTitle
                    }}</span>
                  </div>
                  @if (!form.get('name')?.value?.trim()) {
                    <app-button
                      variant="ghost"
                      size="sm"
                      (click)="useDetectedTitle(res.feedTitle!)"
                    >
                      Use
                    </app-button>
                  }
                </div>
              }

              @if (deliveryMode() === 'NOTICE') {
                <p
                  class="text-xs text-text-secondary bg-bg-info-subtle border border-border-info rounded-xl p-3"
                >
                  Notice-only mode is selected: these items are shown only to verify reachability
                  and will not be stored or grouped.
                </p>
              }

              @if (res.items.length === 0) {
                <p class="text-sm text-text-secondary py-6 text-center">
                  Endpoint responded successfully, but 0 items matched the current configuration.
                </p>
              } @else {
                <div class="flex flex-col gap-3">
                  @for (item of res.items; track $index) {
                    <div
                      class="p-3.5 rounded-xl border border-border-subtle bg-bg-field flex flex-col gap-1.5"
                    >
                      <div class="flex items-start justify-between gap-2">
                        <a
                          [href]="item.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-sm font-medium text-text-primary hover:text-text-accent line-clamp-2"
                        >
                          {{ item.title || 'Untitled item' }}
                        </a>
                        @if (item.url) {
                          <svg
                            lucideExternalLink
                            class="w-3.5 h-3.5 text-icon-tertiary shrink-0 mt-0.5"
                          ></svg>
                        }
                      </div>
                      @if (item.content) {
                        <p class="text-xs text-text-secondary line-clamp-2">{{ item.content }}</p>
                      }
                      <div
                        class="flex items-center gap-2 text-[11px] text-text-tertiary font-mono truncate"
                      >
                        @if (item.publishedAt) {
                          <span>{{ item.publishedAt }}</span>
                          <span>·</span>
                        }
                        <span class="truncate">{{ item.url }}</span>
                      </div>
                    </div>
                  }
                </div>
              }
            }
          } @else {
            <div
              class="rounded-xl border border-dashed border-border-default p-6 text-center flex flex-col items-center gap-2 bg-bg-field"
            >
              <svg lucideFlaskConical class="w-6 h-6 text-icon-secondary"></svg>
              <p class="text-sm font-medium text-text-primary">No preview yet</p>
              <p class="text-xs text-text-secondary leading-relaxed">
                Enter a URL and click <strong>Test &amp; Preview</strong> to check connectivity,
                latency, and up to 3 extracted items.
              </p>
            </div>
          }
        </aside>
      </div>
    </div>
  `,
})
export class DiscoverComponent {
  private fb = inject(FormBuilder);
  private feedsService = inject(FeedsService);
  private toast = inject(ToastService);
  private router = inject(Router);

  sourceType = signal<SourceType>('RSS');
  deliveryMode = signal<DeliveryMode>('INDIVIDUAL');
  apiMethod = signal<'GET' | 'POST'>('GET');

  loading = signal(false);
  testing = signal(false);
  error = signal<string | null>(null);
  preview = signal<TestSourceResponse | null>(null);
  currentTags = signal<string[]>([]);

  readonly httpMethodOptions: SegmentOption[] = [
    { label: 'GET', value: 'GET' },
    { label: 'POST', value: 'POST' },
  ];

  readonly deliveryOptions: DeliveryOption[] = [
    {
      value: 'INDIVIDUAL',
      title: 'Individual items',
      description: 'Save each parsed article as its own timeline entry.',
    },
    {
      value: 'DIGEST',
      title: 'Batch digest',
      description: 'Group 30–300 new items per sync into one expandable digest.',
    },
    {
      value: 'NOTICE',
      title: 'Notice only (no list)',
      description: 'Does NOT parse or group items — notifies only when content changes.',
    },
  ];

  readonly selectorTemplates: CodeTemplate[] = [
    { name: 'RSS Default (Clear)', code: '' },
    {
      name: 'Article List (url + imageUrl + @attr)',
      code: '{\n  "item": "article.post",\n  "title": "h2 a",\n  "url": "h2 a@href",\n  "content": ".excerpt, p",\n  "imageUrl": "img@src",\n  "date": "time@datetime"\n}',
    },
    {
      name: 'Card List (link + image aliases)',
      code: '{\n  "item": ".card",\n  "title": "h3",\n  "link": "a@href",\n  "image": "img@src",\n  "date": ".date"\n}',
    },
    {
      name: 'Single Article Page',
      code: '{\n  "title": "h1",\n  "content": "article, .article-body",\n  "imageUrl": "meta[property=\\"og:image\\"]@content",\n  "author": ".author-name",\n  "date": "time@datetime"\n}',
    },
    {
      name: 'Custom JS Script',
      code: "{\n  \"script\": \"return Array.from(document.querySelectorAll('article')).map(el => ({ title: el.querySelector('h2')?.textContent?.trim(), url: el.querySelector('a')?.href, imageUrl: el.querySelector('img')?.src }))\"\n}",
    },
  ];

  form = this.fb.group({
    url: ['', [Validators.required, Validators.pattern('https?://.+')]],
    name: [''],
    isPrivate: [false],
    selectors: [''],
    apiHeaders: [''],
    apiBody: [''],
    itemsPath: [''],
    idPath: [''],
    titlePath: [''],
    urlPath: [''],
    urlTemplate: [''],
    contentPath: [''],
    imagePath: [''],
    datePath: [''],
  });

  urlLabel = computed(() => {
    switch (this.sourceType()) {
      case 'API':
        return 'API Endpoint URL';
      case 'SCRAPE':
        return 'Page URL';
      default:
        return 'Feed URL';
    }
  });

  urlPlaceholder = computed(() => {
    switch (this.sourceType()) {
      case 'API':
        return 'https://api.example.com/v1/posts';
      case 'SCRAPE':
        return 'https://example.com/blog';
      default:
        return 'https://example.com/feed.xml';
    }
  });

  setSourceType(type: SourceType) {
    this.sourceType.set(type);
    this.error.set(null);
  }

  setDeliveryMode(mode: DeliveryMode) {
    this.deliveryMode.set(mode);
  }

  setApiMethod(method: 'GET' | 'POST') {
    this.apiMethod.set(method);
  }

  addTag(tagValue: string) {
    const tag = tagValue.trim().toLowerCase();
    if (tag && !this.currentTags().includes(tag)) {
      this.currentTags.update((tags) => [...tags, tag]);
    }
  }

  removeTag(tagToRemove: string) {
    this.currentTags.update((tags) => tags.filter((t) => t !== tagToRemove));
  }

  onSelectorsChange(newCode: string) {
    this.form.patchValue({ selectors: newCode });
  }

  useDetectedTitle(title: string) {
    this.form.patchValue({ name: title });
  }

  private buildSourceConfig(): {
    selectors?: Record<string, unknown>;
    apiConfig?: ApiConfig;
    validationError?: string;
  } {
    const val = this.form.value;

    if (this.sourceType() === 'SCRAPE') {
      if (!val.selectors?.trim()) return {};
      try {
        return { selectors: JSON.parse(val.selectors) };
      } catch {
        return { validationError: 'Invalid JSON in HTML selectors' };
      }
    }

    if (this.sourceType() === 'API') {
      let headers: Record<string, string> | undefined;
      if (val.apiHeaders?.trim()) {
        try {
          headers = JSON.parse(val.apiHeaders);
        } catch {
          return { validationError: 'Invalid JSON in API headers' };
        }
      }

      let body: unknown;
      if (this.apiMethod() === 'POST' && val.apiBody?.trim()) {
        try {
          body = JSON.parse(val.apiBody);
        } catch {
          return { validationError: 'Invalid JSON in request body' };
        }
      }

      const apiConfig: ApiConfig = {
        method: this.apiMethod(),
        ...(headers ? { headers } : {}),
        ...(body !== undefined ? { body } : {}),
        ...(val.itemsPath?.trim() ? { itemsPath: val.itemsPath.trim() } : {}),
        ...(val.idPath?.trim() ? { idPath: val.idPath.trim() } : {}),
        ...(val.titlePath?.trim() ? { titlePath: val.titlePath.trim() } : {}),
        ...(val.urlPath?.trim() ? { urlPath: val.urlPath.trim() } : {}),
        ...(val.urlTemplate?.trim() ? { urlTemplate: val.urlTemplate.trim() } : {}),
        ...(val.contentPath?.trim() ? { contentPath: val.contentPath.trim() } : {}),
        ...(val.imagePath?.trim() ? { imagePath: val.imagePath.trim() } : {}),
        ...(val.datePath?.trim() ? { datePath: val.datePath.trim() } : {}),
      };

      return { apiConfig };
    }

    return {};
  }

  async onTestSource() {
    if (this.form.get('url')?.invalid) return;

    this.error.set(null);
    const { selectors, apiConfig, validationError } = this.buildSourceConfig();
    if (validationError) {
      this.error.set(validationError);
      return;
    }

    this.testing.set(true);
    try {
      const payload: TestSourcePayload = {
        url: this.form.value.url!.trim(),
        type: this.sourceType(),
        selectors: selectors ?? null,
        apiConfig: apiConfig ?? null,
      };
      const result = await this.feedsService.testSource(payload);
      this.preview.set(result);
    } catch (err: any) {
      const message = err?.error?.message || err?.message || 'Test request failed';
      this.preview.set({
        ok: false,
        status: err?.status || 0,
        latencyMs: 0,
        items: [],
        error: message,
      });
    } finally {
      this.testing.set(false);
    }
  }

  async onSubmit() {
    if (this.form.invalid) return;

    this.error.set(null);
    const { selectors, apiConfig, validationError } = this.buildSourceConfig();
    if (validationError) {
      this.error.set(validationError);
      return;
    }

    this.loading.set(true);
    const val = this.form.value;
    const trimmedName = val.name?.trim() || undefined;

    try {
      const payload: FeedSubscriptionPayload = {
        url: val.url!.trim(),
        name: trimmedName,
        type: this.sourceType(),
        deliveryMode: this.deliveryMode(),
        tags: this.currentTags().length > 0 ? this.currentTags() : undefined,
        isPrivate: Boolean(val.isPrivate),
        selectors,
        apiConfig,
      };
      await this.feedsService.subscribe(payload);
      this.toast.success('Source subscribed', {
        description: trimmedName || val.url || undefined,
      });
      this.router.navigate(['/']);
    } catch (err: any) {
      const message = err?.error?.message || err?.message || 'Failed to subscribe';
      this.error.set(message);
      this.toast.error('Could not subscribe', { description: message });
    } finally {
      this.loading.set(false);
    }
  }
}
