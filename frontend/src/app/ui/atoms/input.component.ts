import {
  Component,
  ElementRef,
  ViewChild,
  computed,
  forwardRef,
  input,
  model,
  output,
  signal,
} from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms';
import {
  LucideCircleAlert,
  LucideLock,
  LucideMail,
  LucideUser,
} from '@lucide/angular';

let nextInputId = 0;

export type InputLeadingIcon = 'mail' | 'lock' | 'user' | null;

@Component({
  selector: 'app-input',
  standalone: true,
  imports: [LucideCircleAlert, LucideMail, LucideLock, LucideUser],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => InputComponent),
      multi: true,
    },
  ],
  template: `
    <div class="flex flex-col gap-2 w-full">
      @if (label()) {
        <div class="flex items-center gap-1.5 leading-5">
          <label [attr.for]="resolvedId()" class="text-label text-text-primary">
            {{ label() }}
          </label>
          @if (hint()) {
            <span class="text-[13px] font-normal text-text-tertiary">
              {{ hint() }}
            </span>
          }
        </div>
      }

      <div class="relative w-full">
        @switch (leadingIcon()) {
          @case ('mail') {
            <svg
              lucideMail
              class="w-4 h-4 text-icon-tertiary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            ></svg>
          }
          @case ('lock') {
            <svg
              lucideLock
              class="w-4 h-4 text-icon-tertiary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            ></svg>
          }
          @case ('user') {
            <svg
              lucideUser
              class="w-4 h-4 text-icon-tertiary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            ></svg>
          }
        }

        <input
          #nativeInput
          [id]="resolvedId()"
          [type]="type()"
          [name]="name()"
          [placeholder]="placeholder()"
          [disabled]="isDisabled()"
          [readonly]="readonly()"
          [autocomplete]="autocomplete()"
          [value]="value()"
          [attr.aria-label]="!label() && ariaLabel() ? ariaLabel() : null"
          [attr.aria-invalid]="isInvalid() ? 'true' : null"
          [attr.aria-describedby]="hasSubtext() ? helperId() : null"
          (input)="onInput($event)"
          (blur)="onBlur()"
          [class]="inputClasses()"
        />
      </div>

      @if (error()) {
        <p [id]="helperId()" class="flex items-center gap-1.5 text-[13px] leading-5 text-text-danger">
          <svg lucideCircleAlert class="w-3.5 h-3.5 shrink-0 text-icon-danger" aria-hidden="true"></svg>
          <span>{{ error() }}</span>
        </p>
      } @else if (helperText()) {
        <p [id]="helperId()" class="text-[13px] leading-5 text-text-tertiary">
          {{ helperText() }}
        </p>
      }
    </div>
  `,
})
export class InputComponent implements ControlValueAccessor {
  @ViewChild('nativeInput') nativeInput?: ElementRef<HTMLInputElement>;

  private readonly fallbackId = `feeder-input-${++nextInputId}`;
  private readonly cvaDisabled = signal(false);
  private onChange: (val: string) => void = () => undefined;
  private onTouched: () => void = () => undefined;

  inputId = input<string>('');
  label = input<string>('');
  hint = input<string>('');
  helperText = input<string>('');
  error = input<string>('');
  ariaLabel = input<string>('');
  type = input<string>('text');
  name = input<string>('');
  placeholder = input<string>('');
  size = input<'md' | 'lg'>('md');
  disabled = input<boolean>(false);
  readonly = input<boolean>(false);
  autocomplete = input<string>('off');
  invalid = input<boolean>(false);
  monospace = input<boolean>(false);
  leadingIcon = input<InputLeadingIcon>(null);
  value = model<string>('');
  blurred = output<void>();

  resolvedId = computed(() => this.inputId() || this.fallbackId);
  helperId = computed(() => `${this.resolvedId()}-helper`);
  isDisabled = computed(() => this.disabled() || this.cvaDisabled());
  isInvalid = computed(() => this.invalid() || this.error().trim().length > 0);
  hasSubtext = computed(() => this.error().trim().length > 0 || this.helperText().trim().length > 0);

  inputClasses = computed(() => {
    const sizeCls = this.size() === 'lg' ? 'h-12 text-[15px]' : 'h-10 text-sm';
    const paddingCls = this.leadingIcon() ? 'pl-10 pr-4' : 'px-4';
    const fontCls = this.monospace() ? 'font-mono' : 'font-sans';
    let stateCls =
      'bg-bg-field border-border-default hover:border-border-strong focus:border-[1.5px] focus:border-border-focus focus:shadow-focus-ring';
    if (this.isDisabled()) {
      stateCls = 'bg-bg-muted border-border-default opacity-60 cursor-not-allowed';
    } else if (this.isInvalid()) {
      stateCls =
        'bg-bg-field border-border-danger shadow-focus-ring-danger focus:border-border-danger focus:shadow-focus-ring-danger';
    }
    return `w-full rounded-lg border text-text-primary placeholder:text-text-tertiary transition-colors focus:outline-hidden ${sizeCls} ${paddingCls} ${fontCls} ${stateCls}`;
  });

  onInput(e: Event) {
    const val = (e.target as HTMLInputElement).value;
    this.value.set(val);
    this.onChange(val);
  }

  onBlur() {
    this.onTouched();
    this.blurred.emit();
  }

  focus() {
    this.nativeInput?.nativeElement.focus();
  }

  writeValue(value: string | null | undefined): void {
    this.value.set(value ?? '');
  }

  registerOnChange(fn: (val: string) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(isDisabled: boolean): void {
    this.cvaDisabled.set(isDisabled);
  }
}
