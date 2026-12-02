import { Component, computed, HostListener, input, output, signal } from '@angular/core';
import { LucideCheck, LucideExternalLink, LucideLayers, LucideX } from '@lucide/angular';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { IconButtonComponent } from '../ui/atoms/icon-button.component';
import { SearchFieldComponent } from '../ui/atoms/search-field.component';

export interface DigestBatchItem {
  title: string;
  url: string;
  meta?: Record<string, any>;
}

@Component({
  selector: 'app-digest-drawer',
  standalone: true,
  imports: [
    LucideCheck,
    LucideExternalLink,
    LucideLayers,
    LucideX,
    BadgeComponent,
    ButtonComponent,
    IconButtonComponent,
    SearchFieldComponent,
  ],
  template: `
    @if (open() && article(); as digest) {
      <div
        class="fixed inset-0 z-50 flex justify-end bg-bg-overlay backdrop-blur-[4px] modal-scrim-enter"
        (click)="onClose()"
        role="dialog"
        aria-modal="true"
        aria-labelledby="digest-drawer-title"
      >
        <div
          class="relative w-full max-w-xl h-full bg-bg-surface border-l border-border-default shadow-elevation-4 flex flex-col"
          (click)="$event.stopPropagation()"
        >
          <!-- Header -->
          <div class="p-6 border-b border-border-subtle flex items-start justify-between gap-4">
            <div class="min-w-0">
              <div class="flex items-center gap-2 mb-1.5">
                <span
                  class="inline-flex items-center gap-1 text-xs font-medium text-text-secondary"
                >
                  <svg lucideLayers class="w-3.5 h-3.5 text-icon-accent"></svg>
                  <span>{{ digest.source?.name || 'Batch Digest' }}</span>
                </span>
                <app-badge tone="accent" [label]="totalCount() + ' items'"></app-badge>
              </div>
              <h2
                id="digest-drawer-title"
                class="text-heading-h2 font-medium text-text-primary tracking-tight line-clamp-2"
              >
                {{ digest.title }}
              </h2>
            </div>

            <app-icon-button label="Close digest drawer" (click)="onClose()">
              <svg lucideX class="w-5 h-5"></svg>
            </app-icon-button>
          </div>

          <!-- Internal search -->
          <div class="px-6 py-4 border-b border-border-subtle bg-bg-field">
            <app-search-field
              [value]="searchQuery()"
              (valueChange)="searchQuery.set($event)"
              [showShortcut]="false"
              placeholder="Filter items inside this digest..."
            ></app-search-field>
          </div>

          <!-- Batch items list -->
          <div class="flex-1 overflow-y-auto p-6">
            @if (filteredItems().length === 0) {
              <p class="text-sm text-text-secondary text-center py-10">
                No digest items match "{{ searchQuery() }}".
              </p>
            } @else {
              <ul class="divide-y divide-border-subtle">
                @for (item of filteredItems(); track item.url || $index) {
                  <li class="py-3.5 first:pt-0 last:pb-0">
                    <div class="flex items-start justify-between gap-3">
                      <div class="min-w-0 flex-1">
                        <a
                          [href]="item.url"
                          target="_blank"
                          rel="noopener noreferrer"
                          class="text-sm font-medium text-text-primary hover:text-text-accent transition-colors block"
                        >
                          {{ item.title }}
                        </a>
                        @if (metaText(item)) {
                          <p class="text-xs text-text-secondary mt-1 line-clamp-2">
                            {{ metaText(item) }}
                          </p>
                        }
                        <span class="text-[11px] font-mono text-text-tertiary truncate block mt-1">
                          {{ item.url }}
                        </span>
                      </div>
                      <a
                        [href]="item.url"
                        target="_blank"
                        rel="noopener noreferrer"
                        class="press p-1.5 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover shrink-0"
                        aria-label="Open item"
                      >
                        <svg lucideExternalLink class="w-4 h-4"></svg>
                      </a>
                    </div>
                  </li>
                }
              </ul>
            }
          </div>

          <!-- Footer -->
          <div
            class="p-6 border-t border-border-subtle bg-bg-surface flex items-center justify-between gap-3"
          >
            <span class="text-xs text-text-secondary">
              Showing {{ filteredItems().length }} of {{ totalCount() }}
            </span>
            <div class="flex items-center gap-2">
              <app-button variant="ghost" size="md" (click)="onClose()">Close</app-button>
              <app-button
                variant="primary"
                size="md"
                [disabled]="marking() || totalCount() === 0"
                (click)="onMarkAllRead()"
              >
                <svg lucideCheck class="w-4 h-4"></svg>
                <span>Mark all {{ totalCount() }} as read</span>
              </app-button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
})
export class DigestDrawerComponent {
  open = input<boolean>(false);
  article = input<any | null>(null);
  marking = input<boolean>(false);

  close = output<void>();
  markAllRead = output<any>();

  searchQuery = signal('');

  items = computed<DigestBatchItem[]>(() => {
    const raw = this.article()?.batchItems;
    return Array.isArray(raw) ? raw : [];
  });

  totalCount = computed(() => this.items().length);

  filteredItems = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const list = this.items();
    if (!q) return list;
    return list.filter((item) => {
      const hay = `${item.title || ''} ${item.url || ''} ${this.metaText(item)}`.toLowerCase();
      return hay.includes(q);
    });
  });

  metaText(item: DigestBatchItem): string {
    if (!item.meta) return '';
    return Object.entries(item.meta)
      .filter(([, v]) => v !== null && v !== undefined && String(v).trim() !== '')
      .map(([, v]) => String(v))
      .join(' · ');
  }

  onClose() {
    this.searchQuery.set('');
    this.close.emit();
  }

  onMarkAllRead() {
    const digest = this.article();
    if (digest) {
      this.markAllRead.emit(digest);
    }
  }

  @HostListener('window:keydown.escape')
  onEscape() {
    if (this.open()) {
      this.onClose();
    }
  }
}
