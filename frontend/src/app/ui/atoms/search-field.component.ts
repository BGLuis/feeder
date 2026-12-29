import { Component, ElementRef, ViewChild, HostListener, input, model } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LucideSearch, LucideX } from '@lucide/angular';

@Component({
  selector: 'app-search-field',
  standalone: true,
  imports: [FormsModule, LucideSearch, LucideX],
  template: `
    <div class="relative flex items-center w-full">
      <svg
        lucideSearch
        class="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-icon-secondary pointer-events-none"
      ></svg>
      <input
        #inputRef
        type="text"
        [placeholder]="placeholder()"
        [(ngModel)]="value"
        (keydown.escape)="clear()"
        [disabled]="disabled()"
        [attr.aria-label]="ariaLabel() || placeholder()"
        [class]="inputClasses()"
      />
      @if (value()) {
        <button
          type="button"
          (click)="clear()"
          class="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-full text-icon-tertiary hover:text-icon-primary hover:bg-bg-hover transition-colors"
          aria-label="Limpar pesquisa"
        >
          <svg lucideX class="w-3.5 h-3.5"></svg>
        </button>
      } @else if (showShortcut()) {
        <kbd
          class="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 hidden sm:inline-flex items-center px-1.5 py-px rounded-sm bg-bg-muted text-xs font-mono text-text-tertiary select-none"
        >/</kbd>
      }
    </div>
  `,
})
export class SearchFieldComponent {
  @ViewChild('inputRef') inputRef?: ElementRef<HTMLInputElement>;

  value = model<string>('');
  placeholder = input<string>('Search...');
  ariaLabel = input<string>('');
  disabled = input<boolean>(false);
  showShortcut = input<boolean>(true);
  pill = input<boolean>(true);

  inputClasses() {
    const shape = this.pill() ? 'h-9 rounded-full' : 'h-10 rounded-lg';
    return `w-full pl-9 pr-9 ${shape} border border-border-default bg-bg-surface text-text-primary placeholder:text-text-tertiary text-[13px] transition-colors hover:border-border-strong focus:border-[1.5px] focus:border-border-focus focus:outline-hidden focus:shadow-focus-ring disabled:bg-bg-muted disabled:opacity-60 disabled:cursor-not-allowed`;
  }

  clear() {
    this.value.set('');
  }

  focus() {
    this.inputRef?.nativeElement.focus();
  }

  @HostListener('window:keydown', ['$event'])
  handleGlobalShortcut(e: KeyboardEvent) {
    if (!this.showShortcut() || this.disabled()) return;
    const dialog = document.querySelector('[role="dialog"]');
    if (dialog && !dialog.contains(this.inputRef?.nativeElement ?? null)) return;
    if (e.key === '/' && document.activeElement !== this.inputRef?.nativeElement) {
      const activeTag = document.activeElement?.tagName;
      if (activeTag !== 'INPUT' && activeTag !== 'TEXTAREA') {
        e.preventDefault();
        this.focus();
      }
    }
  }
}
