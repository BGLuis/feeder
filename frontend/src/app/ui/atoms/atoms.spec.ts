import { Component, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { ToggleComponent } from './toggle.component';
import { CounterComponent } from './counter.component';
import { ChipComponent } from './chip.component';
import { TagComponent } from './tag.component';
import { BadgeComponent } from './badge.component';
import { SegmentedComponent } from './segmented.component';
import { AvatarComponent } from './avatar.component';
import { SourceMarkComponent } from './source-mark.component';
import { SearchFieldComponent } from './search-field.component';
import { SelectComponent } from './select.component';

import { ButtonComponent } from './button.component';
import { InputComponent } from './input.component';
import { IconButtonComponent } from './icon-button.component';

@Component({
  imports: [
    FormsModule,
    ToggleComponent,
    CounterComponent,
    ChipComponent,
    TagComponent,
    BadgeComponent,
    SegmentedComponent,
    AvatarComponent,
    SourceMarkComponent,
    SearchFieldComponent,
    SelectComponent,
    ButtonComponent,
    InputComponent,
    IconButtonComponent,
  ],
  template: `
    <app-toggle label="Notifications" [(checked)]="on" [disabled]="toggleDisabled()" />
    <app-counter [value]="n()" />
    <app-chip label="Tech" [count]="5" [(selected)]="chipSelected" />
    <app-tag label="javascript" tone="accent" [removable]="true" (remove)="tagRemoved.set(true)" />
    <app-badge label="Active" tone="accent" [dot]="true" />
    <app-segmented [options]="segmentOptions" [(value)]="selectedSegment" />
    <app-avatar name="Alice Bob" size="md" />
    <app-source-mark name="Hacker News" color="#ff6600" [favicon]="faviconUrl()" size="sm" />
    <app-search-field [(value)]="searchText" placeholder="Filter articles" />
    <app-select [options]="selectOptions" [(value)]="selectedValue" />
    <app-button variant="primary" size="md">Click me</app-button>
    <app-input
      inputId="demo-input"
      label="Feed URL"
      hint="(Optional)"
      helperText="RSS or Atom URL"
      [error]="inputError()"
      [(ngModel)]="inputValue"
      placeholder="Enter text"
      [invalid]="inputInvalid()"
    />
    <app-icon-button label="Close modal"><span class="icon">X</span></app-icon-button>
  `,
})
class HostComponent {
  on = signal(false);
  toggleDisabled = signal(false);
  n = signal(0);
  chipSelected = signal(false);
  tagRemoved = signal(false);
  faviconUrl = signal<string | null>(null);
  inputValue = signal('initial');
  inputInvalid = signal(false);
  inputError = signal('');
  segmentOptions = [
    { label: 'All', value: 'all', icon: 'list' },
    { label: 'Unread', value: 'unread', icon: 'sparkles' },
  ];
  selectedSegment = signal('all');
  searchText = signal('');
  selectOptions = [
    { label: 'Option 1', value: '1' },
    { label: 'Option 2', value: '2' },
  ];
  selectedValue = signal('1');
}

describe('atoms', () => {
  function setup() {
    const fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
    return fixture;
  }

  it('toggle exposes role=switch and flips aria-checked on click', () => {
    const fixture = setup();
    const btn = fixture.nativeElement.querySelector('[role="switch"]') as HTMLButtonElement;
    expect(btn.getAttribute('aria-checked')).toBe('false');
    btn.click();
    fixture.detectChanges();
    expect(btn.getAttribute('aria-checked')).toBe('true');
    expect(fixture.componentInstance.on()).toBe(true);
  });

  it('counter is hidden at 0, shows the value, and caps at 99+', () => {
    const fixture = setup();
    const text = () => (fixture.nativeElement.querySelector('app-counter') as HTMLElement).textContent!.trim();
    expect(text()).toBe('');
    fixture.componentInstance.n.set(7);
    fixture.detectChanges();
    expect(text()).toBe('7');
    fixture.componentInstance.n.set(100);
    fixture.detectChanges();
    expect(text()).toBe('99+');
  });

  it('chip toggles selection on click', () => {
    const fixture = setup();
    const chipBtn = fixture.nativeElement.querySelector('app-chip button') as HTMLButtonElement;
    expect(chipBtn.getAttribute('aria-pressed')).toBe('false');
    chipBtn.click();
    fixture.detectChanges();
    expect(chipBtn.getAttribute('aria-pressed')).toBe('true');
    expect(fixture.componentInstance.chipSelected()).toBe(true);
  });

  it('tag emits remove event', () => {
    const fixture = setup();
    const removeBtn = fixture.nativeElement.querySelector('app-tag button') as HTMLButtonElement;
    expect(removeBtn).toBeTruthy();
    removeBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.tagRemoved()).toBe(true);
  });

  it('badge displays label and dot', () => {
    const fixture = setup();
    const badge = fixture.nativeElement.querySelector('app-badge') as HTMLElement;
    expect(badge.textContent?.trim()).toContain('Active');
    expect(badge.querySelector('span.rounded-full.h-1\\.5')).toBeTruthy();
  });

  it('segmented updates value on option click and renders option icons', () => {
    const fixture = setup();
    const buttons = fixture.nativeElement.querySelectorAll('app-segmented button');
    expect(buttons.length).toBe(2);
    expect(buttons[0].querySelector('svg')).toBeTruthy();
    expect(buttons[1].querySelector('svg')).toBeTruthy();
    expect(fixture.componentInstance.selectedSegment()).toBe('all');
    (buttons[1] as HTMLButtonElement).click();
    fixture.detectChanges();
    expect(fixture.componentInstance.selectedSegment()).toBe('unread');
  });

  it('avatar extracts uppercase initial', () => {
    const fixture = setup();
    const avatar = fixture.nativeElement.querySelector('app-avatar') as HTMLElement;
    expect(avatar.textContent?.trim()).toBe('A');
  });

  it('source-mark displays initial and background color', () => {
    const fixture = setup();
    const mark = fixture.nativeElement.querySelector('app-source-mark > div') as HTMLElement;
    expect(mark.textContent?.trim()).toBe('H');
    expect(mark.style.backgroundColor).toContain('255, 102, 0');
  });

  it('search-field renders pill styling without dropping base classes, updates value and clears', () => {
    const fixture = setup();
    const input = fixture.nativeElement.querySelector('app-search-field input') as HTMLInputElement;
    expect(input.classList.contains('rounded-full')).toBe(true);
    expect(input.classList.contains('w-full')).toBe(true);
    expect(input.classList.contains('bg-bg-surface')).toBe(true);
    expect(input.classList.contains('border-border-default')).toBe(true);

    input.value = 'query';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.searchText()).toBe('query');

    const clearBtn = fixture.nativeElement.querySelector('app-search-field button') as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    clearBtn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.searchText()).toBe('');
  });

  it('button defaults to type=button and renders content and classes', () => {
    const fixture = setup();
    const btn = fixture.nativeElement.querySelector('app-button button') as HTMLButtonElement;
    expect(btn.type).toBe('button');
    expect(btn.textContent?.trim()).toBe('Click me');
    expect(btn.classList.contains('bg-bg-inverse')).toBe(true);
  });

  it('input pairs label/hint, supports ngModel, and binds aria-describedby for helper and error', async () => {
    const fixture = setup();
    await fixture.whenStable();
    fixture.detectChanges();

    const input = fixture.nativeElement.querySelector('app-input input') as HTMLInputElement;
    const label = fixture.nativeElement.querySelector('app-input label') as HTMLLabelElement;
    expect(label.getAttribute('for')).toBe('demo-input');
    expect(input.id).toBe('demo-input');
    expect(input.value).toBe('initial');
    expect(input.placeholder).toBe('Enter text');
    expect(input.classList.contains('w-full')).toBe(true);
    expect(input.getAttribute('aria-describedby')).toBe('demo-input-helper');
    expect(fixture.nativeElement.querySelector('#demo-input-helper')?.textContent).toContain('RSS or Atom URL');

    input.value = 'updated';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(fixture.componentInstance.inputValue()).toBe('updated');

    fixture.componentInstance.inputInvalid.set(true);
    fixture.componentInstance.inputError.set('Enter a valid URL');
    fixture.detectChanges();
    expect(input.classList.contains('border-border-danger')).toBe(true);
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(fixture.nativeElement.querySelector('#demo-input-helper')?.textContent).toContain('Enter a valid URL');
    expect(fixture.nativeElement.querySelector('app-input svg[lucideCircleAlert]')).toBeTruthy();
  });

  it('icon-button renders aria-label', () => {
    const fixture = setup();
    const btn = fixture.nativeElement.querySelector('app-icon-button button') as HTMLButtonElement;
    expect(btn.getAttribute('aria-label')).toBe('Close modal');
  });

  it('toggle does not change state when disabled', () => {
    const fixture = setup();
    fixture.componentInstance.toggleDisabled.set(true);
    fixture.detectChanges();

    const btn = fixture.nativeElement.querySelector('[role="switch"]') as HTMLButtonElement;
    btn.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.on()).toBe(false);
  });

  it('counter uses accent emerald background matching Figma', () => {
    const fixture = setup();
    fixture.componentInstance.n.set(5);
    fixture.detectChanges();
    const span = fixture.nativeElement.querySelector('app-counter span') as HTMLElement;
    expect(span.classList.contains('bg-bg-accent')).toBe(true);
    expect(span.classList.contains('text-text-on-accent')).toBe(true);
  });

  it('source-mark renders favicon image when provided and falls back to initial on error', () => {
    const fixture = setup();
    fixture.componentInstance.faviconUrl.set('/api/feeds/favicon?url=https%3A%2F%2Fnews.ycombinator.com');
    fixture.detectChanges();

    const img = fixture.nativeElement.querySelector('app-source-mark img') as HTMLImageElement;
    expect(img).toBeTruthy();
    expect(img.getAttribute('src')).toContain('/api/feeds/favicon');

    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('app-source-mark img')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-source-mark span')?.textContent?.trim()).toBe('H');
  });

  it('chip and tag prevent word compression with whitespace-nowrap shrink-0', () => {
    const fixture = setup();
    const chipBtn = fixture.nativeElement.querySelector('app-chip button') as HTMLElement;
    const tagSpan = fixture.nativeElement.querySelector('app-tag > span') as HTMLElement;
    expect(chipBtn.classList.contains('whitespace-nowrap')).toBe(true);
    expect(chipBtn.classList.contains('shrink-0')).toBe(true);
    expect(tagSpan.classList.contains('whitespace-nowrap')).toBe(true);
    expect(tagSpan.classList.contains('shrink-0')).toBe(true);
  });
});
