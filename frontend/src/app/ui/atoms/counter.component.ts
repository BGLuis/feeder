import { Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-counter',
  standalone: true,
  template: `
    @if (display(); as text) {
      <span
        class="inline-flex h-[18px] min-w-[20px] items-center justify-center rounded-full bg-bg-accent px-1.5 text-xs font-medium text-text-on-accent"
      >
        {{ text }}
      </span>
    }
  `,
})
export class CounterComponent {
  value = input<number>(0);
  display = computed(() => {
    const v = this.value();
    if (v <= 0) return '';
    return v > 99 ? '99+' : String(v);
  });
}
