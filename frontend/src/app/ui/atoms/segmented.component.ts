import { Component, input, model } from '@angular/core';
import {
  LucideRows3,
  LucideLayoutList,
  LucideNewspaper,
  LucideList,
  LucideSparkles,
  LucideSun,
  LucideMoon,
  LucideMonitor,
} from '@lucide/angular';

export interface SegmentOption {
  label?: string;
  value: any;
  icon?: string;
  ariaLabel?: string;
}

@Component({
  selector: 'app-segmented',
  standalone: true,
  imports: [
    LucideRows3,
    LucideLayoutList,
    LucideNewspaper,
    LucideList,
    LucideSparkles,
    LucideSun,
    LucideMoon,
    LucideMonitor,
  ],
  template: `
    <div
      class="inline-flex items-center gap-1 rounded-full bg-bg-muted p-1 border border-border-subtle"
      role="group"
      [attr.aria-label]="ariaLabel()"
    >
      @for (opt of options(); track opt.value) {
        <button
          type="button"
          (click)="value.set(opt.value)"
          [attr.aria-pressed]="value() === opt.value"
          [attr.aria-label]="opt.ariaLabel || opt.label || opt.icon"
          [title]="opt.ariaLabel || opt.label || ''"
          [class]="buttonClass(opt)"
        >
          @if (opt.icon) {
            @switch (opt.icon) {
              @case ('rows-3') {
                <svg lucideRows3 class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('layout-list') {
                <svg lucideLayoutList class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('newspaper') {
                <svg lucideNewspaper class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('list') {
                <svg lucideList class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('sparkles') {
                <svg lucideSparkles class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('sun') {
                <svg lucideSun class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('moon') {
                <svg lucideMoon class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
              @case ('monitor') {
                <svg lucideMonitor class="w-3.5 h-3.5 shrink-0" aria-hidden="true"></svg>
              }
            }
          }
          @if (opt.label) {
            <span>{{ opt.label }}</span>
          }
        </button>
      }
    </div>
  `,
})
export class SegmentedComponent {
  options = input.required<SegmentOption[]>();
  value = model<any>();
  ariaLabel = input<string>('Segmented options');

  buttonClass(opt: SegmentOption) {
    const padding = opt.label ? 'px-3' : 'w-8 px-0';
    const active =
      this.value() === opt.value
        ? 'bg-bg-segment-selected text-text-primary shadow-elevation-1'
        : 'text-text-secondary hover:text-text-primary';
    return `relative flex items-center justify-center gap-1.5 h-7 rounded-full ${padding} text-xs font-medium whitespace-nowrap transition-all select-none focus-visible:outline-hidden focus-visible:shadow-focus-ring ${active}`;
  }
}
