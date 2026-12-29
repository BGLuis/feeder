import { Component, computed, effect, input, output, signal } from '@angular/core';
import { LucideCheck, LucideExternalLink, LucideFileDiff } from '@lucide/angular';
import { PageChangeSnapshot, PageDiffResponse } from '../core/services/watchlist.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { TagComponent } from '../ui/atoms/tag.component';
import { ModalComponent } from '../ui/organisms/modal.component';

@Component({
  selector: 'app-diff-viewer-modal',
  standalone: true,
  imports: [
    LucideCheck,
    LucideExternalLink,
    LucideFileDiff,
    BadgeComponent,
    ButtonComponent,
    TagComponent,
    ModalComponent,
  ],
  template: `
    <app-modal
      [open]="open()"
      [title]="monitor()?.title || 'Page diff'"
      [subtitle]="monitor()?.url || ''"
      (close)="close.emit()"
    >
      @if (loading()) {
        <div class="py-12 flex flex-col items-center justify-center gap-3">
          <span
            class="w-6 h-6 border-2 border-border-default border-t-text-primary rounded-full animate-spin"
          ></span>
          <p class="text-sm text-text-secondary">Loading diff snapshots...</p>
        </div>
      } @else if (monitor(); as m) {
        <div class="flex flex-col gap-4">
          <!-- Metadata row -->
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-2">
              <app-tag [label]="m.cssSelector || 'body'" tone="neutral"></app-tag>
              <app-badge
                [tone]="m.hasUnseenDiff ? 'warning' : 'neutral'"
                [dot]="m.hasUnseenDiff"
                [label]="m.hasUnseenDiff ? 'Unseen change' : 'Seen'"
              ></app-badge>
            </div>

            @if (snapshots().length > 1) {
              <div class="flex items-center gap-1.5">
                @for (snap of snapshots(); track snap.id; let i = $index) {
                  <button
                    type="button"
                    (click)="selectedSnapshotIndex.set(i)"
                    class="px-2.5 py-1 rounded-md text-xs font-mono border transition-colors"
                    [class]="
                      selectedSnapshotIndex() === i
                        ? 'bg-bg-inverse text-text-inverse border-bg-inverse'
                        : 'bg-bg-field text-text-secondary border-border-default hover:text-text-primary'
                    "
                  >
                    #{{ snapshots().length - i }}
                  </button>
                }
              </div>
            }
          </div>

          <!-- Unified +/- Diff Block -->
          @if (activeSnapshot(); as snap) {
            <div class="text-xs text-text-tertiary font-mono">
              Detected: {{ formatDate(snap.detectedAt) }}
            </div>
            <div
              class="rounded-xl border border-border-default bg-bg-field overflow-x-auto max-h-[420px] overflow-y-auto"
            >
              <pre
                class="p-4 text-mono-sm font-mono leading-relaxed min-w-full m-0"
              >@for (line of snap.diffLines; track $index) {<div
                class="px-2 py-0.5 rounded-sm whitespace-pre-wrap wrap-break-word"
                [class]="lineClass(line)"
              >{{ line }}</div>}</pre>
            </div>
          } @else {
            <div
              class="rounded-xl border border-dashed border-border-default p-8 text-center flex flex-col items-center gap-2 bg-bg-field"
            >
              <svg lucideFileDiff class="w-6 h-6 text-icon-secondary"></svg>
              <p class="text-sm font-medium text-text-primary">No diff snapshots yet</p>
              <p class="text-xs text-text-secondary max-w-sm">
                This monitor has not detected a content change since its baseline snapshot.
              </p>
              @if (m.lastText) {
                <pre
                  class="mt-3 w-full text-left p-3 rounded-lg bg-bg-surface border border-border-subtle text-mono-sm font-mono text-text-secondary overflow-x-auto max-h-40 whitespace-pre-wrap"
                  >{{ m.lastText }}</pre>
              }
            </div>
          }
        </div>
      }

      <div footer class="w-full flex flex-wrap items-center justify-between gap-3">
        @if (monitor(); as m) {
          <a
            [href]="m.url"
            target="_blank"
            rel="noopener noreferrer"
            class="inline-flex items-center justify-center gap-2 rounded-full font-medium h-10 px-4 text-sm bg-bg-surface text-text-primary border border-border-default hover:bg-bg-muted press focus-visible:outline-hidden focus-visible:shadow-focus-ring"
          >
            <span>Open page</span>
            <svg lucideExternalLink class="w-4 h-4"></svg>
          </a>

          <div class="flex items-center gap-2">
            <app-button variant="ghost" size="md" (click)="close.emit()">Close</app-button>
            <app-button
              variant="primary"
              size="md"
              [disabled]="!m.hasUnseenDiff || marking()"
              (click)="markSeen.emit(m.id)"
            >
              <svg lucideCheck class="w-4 h-4"></svg>
              <span>{{ marking() ? 'Marking...' : 'Mark diff as seen' }}</span>
            </app-button>
          </div>
        }
      </div>
    </app-modal>
  `,
})
export class DiffViewerModalComponent {
  open = input<boolean>(false);
  diffData = input<PageDiffResponse | null>(null);
  loading = input<boolean>(false);
  marking = input<boolean>(false);

  close = output<void>();
  markSeen = output<string>();

  selectedSnapshotIndex = signal(0);

  monitor = computed(() => this.diffData()?.monitor || null);
  snapshots = computed<PageChangeSnapshot[]>(() => this.diffData()?.snapshots || []);

  activeSnapshot = computed<PageChangeSnapshot | null>(() => {
    const list = this.snapshots();
    if (list.length === 0) return null;
    const idx = Math.min(this.selectedSnapshotIndex(), list.length - 1);
    return list[idx] || null;
  });

  constructor() {
    effect(() => {
      if (this.open()) {
        this.selectedSnapshotIndex.set(0);
      }
    });
  }

  lineClass(line: string): string {
    if (line.startsWith('+') && !line.startsWith('+++')) {
      return 'bg-bg-accent-subtle text-text-accent';
    }
    if (line.startsWith('-') && !line.startsWith('---')) {
      return 'bg-bg-danger-subtle text-text-danger';
    }
    if (line.startsWith('@@') || line.startsWith('---') || line.startsWith('+++')) {
      return 'text-text-info font-semibold';
    }
    return 'text-text-secondary';
  }

  formatDate(value: string): string {
    try {
      return new Date(value).toLocaleString();
    } catch {
      return value;
    }
  }
}
