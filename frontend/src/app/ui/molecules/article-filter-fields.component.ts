import { Component, input, model } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { InputComponent } from '../atoms/input.component';
import { ToggleComponent } from '../atoms/toggle.component';

/** The API takes at most this many keywords, each this long. */
const KEYWORDS_MAX = 20;
const KEYWORD_LENGTH_MAX = 60;

export function parseKeywords(text: string): string[] {
  const words = text.split(',').map((word) => word.trim().slice(0, KEYWORD_LENGTH_MAX));
  return [...new Set(words.filter(Boolean))].slice(0, KEYWORDS_MAX);
}

@Component({
  selector: 'app-article-filter-fields',
  standalone: true,
  imports: [InputComponent, ToggleComponent, TranslatePipe],
  template: `
    <fieldset class="flex flex-col gap-3 min-w-0">
      <legend class="text-label text-text-primary mb-2">{{ 'FILTER.TITLE' | translate }}</legend>
      <div
        class="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-bg-field border border-border-default"
      >
        <div class="min-w-0">
          <span class="text-sm font-medium text-text-primary block">
            {{ 'FILTER.HAS_IMAGE' | translate }}
          </span>
          <span class="text-xs text-text-tertiary">
            {{ 'FILTER.HAS_IMAGE_DESC' | translate }}
          </span>
        </div>
        <app-toggle
          [checked]="hasImage()"
          [label]="'FILTER.HAS_IMAGE' | translate"
          (checkedChange)="hasImage.set($event)"
        ></app-toggle>
      </div>
      <app-input
        [inputId]="idPrefix() + '-keywords'"
        [size]="size()"
        [label]="'FILTER.KEYWORDS' | translate"
        [placeholder]="'FILTER.KEYWORDS_PLACEHOLDER' | translate"
        [helperText]="'FILTER.KEYWORDS_HINT' | translate"
        [(value)]="keywords"
      ></app-input>
    </fieldset>
  `,
})
export class ArticleFilterFieldsComponent {
  idPrefix = input.required<string>();
  size = input<'md' | 'lg'>('md');
  hasImage = model(false);
  /** Comma-separated, as typed; see parseKeywords. */
  keywords = model('');
}
