import { Directive, input } from '@angular/core';

/** Selected state of the reader cards. A card is focusable only while selected, so it adds no Tab stop. */
@Directive({
  selector: '[appSelectableCard]',
  standalone: true,
  host: {
    '[attr.data-article-id]': 'article().id',
    '[class]': 'selected() ? selectedClasses : null',
    '[attr.role]': "selected() ? 'group' : null",
    '[attr.tabindex]': "selected() ? '-1' : null",
    '[attr.aria-current]': "selected() ? 'true' : null",
    '[attr.aria-label]': 'selected() ? article().title : null',
  },
})
export class SelectableCardDirective {
  article = input.required<any>();
  selected = input<boolean>(false);

  /** The ring is an overlay because the opaque card would cover an outline, and the compact list clips an outer one. */
  readonly selectedClasses =
    'relative focus-visible:shadow-none after:absolute after:inset-0 after:rounded-2xl after:border-2 after:border-icon-accent after:pointer-events-none ' +
    'scroll-mt-10 scroll-mb-4 max-md:scroll-mb-20';
}
