import { Component, input } from '@angular/core';
import { CommonModule } from '@angular/common';
import { RouterLink } from '@angular/router';
import {
  LucideArrowRight,
  LucideBookmark,
  LucideNewspaper,
  LucideRss,
  LucideTag,
} from '@lucide/angular';

export type StatEmphasis = 'default' | 'highlight';
export type StatIcon = 'newspaper' | 'rss' | 'tag' | 'bookmark';

@Component({
  selector: 'app-stat-card',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    LucideArrowRight,
    LucideNewspaper,
    LucideRss,
    LucideTag,
    LucideBookmark,
  ],
  template: `
    <div
      class="rounded-2xl border p-5 sm:p-6 min-w-0 overflow-hidden flex flex-col justify-between shadow-elevation-1 transition-all"
      [class]="
        emphasis() === 'highlight'
          ? 'bg-bg-inverse border-border-default text-text-inverse'
          : 'bg-bg-surface border-border-default text-text-primary'
      "
    >
      <div class="min-w-0">
        <div class="flex items-start justify-between gap-2 mb-3">
          <span
            class="text-overline uppercase tracking-[0.08em] font-semibold leading-snug min-w-0"
            [class]="emphasis() === 'highlight' ? 'text-text-inverse opacity-75' : 'text-text-tertiary'"
          >
            {{ label() }}
          </span>
          @if (icon()) {
            <span
              class="w-4 h-4 flex items-center justify-center shrink-0 mt-0.5"
              [class]="
                emphasis() === 'highlight'
                  ? 'text-text-inverse opacity-70'
                  : 'text-icon-tertiary'
              "
              aria-hidden="true"
            >
              @switch (icon()) {
                @case ('newspaper') {
                  <svg lucideNewspaper class="w-4 h-4"></svg>
                }
                @case ('rss') {
                  <svg lucideRss class="w-4 h-4"></svg>
                }
                @case ('tag') {
                  <svg lucideTag class="w-4 h-4"></svg>
                }
                @case ('bookmark') {
                  <svg lucideBookmark class="w-4 h-4"></svg>
                }
              }
            </span>
          }
        </div>

        <div
          class="text-display-stat font-light"
          [class]="emphasis() === 'highlight' ? 'text-text-inverse' : 'text-text-primary'"
        >
          {{ value() }}
        </div>

        @if (delta()) {
          <p
            class="text-xs font-medium mt-1.5 wrap-break-word"
            [class]="emphasis() === 'highlight' ? 'text-text-inverse opacity-75' : 'text-text-accent'"
          >
            {{ delta() }}
          </p>
        }

        @if (description()) {
          <p
            class="text-body-sm mt-1.5 leading-relaxed wrap-break-word"
            [class]="emphasis() === 'highlight' ? 'text-text-inverse opacity-70' : 'text-text-secondary'"
          >
            {{ description() }}
          </p>
        }
      </div>

      @if (link() && linkText()) {
        <div class="mt-4">
          <a
            [routerLink]="link()"
            [queryParams]="queryParams()"
            class="inline-flex items-center gap-1.5 text-sm font-medium hover:underline transition-colors"
            [class]="emphasis() === 'highlight' ? 'text-text-inverse' : 'text-text-accent'"
          >
            <span>{{ linkText() }}</span>
            <svg lucideArrowRight class="w-4 h-4"></svg>
          </a>
        </div>
      }
    </div>
  `,
})
export class StatCardComponent {
  label = input.required<string>();
  value = input.required<string | number>();
  delta = input<string | undefined>(undefined);
  icon = input<StatIcon | undefined>(undefined);
  description = input<string>('');
  link = input<string | undefined>(undefined);
  queryParams = input<Record<string, string> | undefined>(undefined);
  linkText = input<string | undefined>(undefined);
  emphasis = input<StatEmphasis>('default');
}
