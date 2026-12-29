import {
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  afterNextRender,
  effect,
  inject
} from '@angular/core';
import { CommonModule } from '@angular/common';
import { ThemeService } from '../../core/theme.service';

export interface CodeTemplate {
  name: string;
  code: string;
}

@Component({
  selector: 'app-code-editor',
  standalone: true,
  imports: [CommonModule],
  template: `
    <div class="flex flex-col w-full border border-border-default rounded-xl overflow-hidden bg-bg-surface">
      <!-- Toolbar: filename + inline template pill tabs -->
      <div class="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-bg-muted border-b border-border-default">
        <span class="text-xs font-mono font-medium text-text-secondary">
          {{ title }}
        </span>

        @if (templates.length > 0) {
          <div class="inline-flex items-center flex-wrap gap-1 rounded-lg bg-bg-surface p-0.5 border border-border-subtle">
            @for (tpl of templates; track tpl.name; let i = $index) {
              <button
                type="button"
                (click)="applyTemplateByIndex(i)"
                class="px-2.5 py-1 rounded-md text-xs font-medium transition-colors focus-visible:outline-hidden focus-visible:shadow-focus-ring"
                [class]="
                  selectedTemplateIndex === i
                    ? 'bg-bg-selected text-text-primary'
                    : 'text-text-secondary hover:text-text-primary hover:bg-bg-hover'
                "
              >
                {{ tpl.name }}
              </button>
            }
          </div>
        }
      </div>

      <!-- Editor Container -->
      <div class="w-full relative" [style.height]="height">
        <div #editorContainer class="absolute inset-0 w-full h-full"></div>
      </div>
    </div>
  `
})
export class CodeEditorComponent implements OnInit, OnDestroy, OnChanges {
  @ViewChild('editorContainer', { static: true }) editorContainer!: ElementRef;

  @Input() title: string = 'selectors.json';
  @Input() height: string = '400px';
  @Input() language: string = 'json';
  @Input() code: string = '';
  @Input() templates: CodeTemplate[] = [];

  @Output() codeChange = new EventEmitter<string>();

  selectedTemplateIndex: number | null = null;

  private editor: any;
  private monaco: any;
  private theme = inject(ThemeService);

  constructor() {
    afterNextRender(() => {
      this.initMonaco();
    });
    effect(() => {
      const monacoTheme = this.theme.isDarkMode() ? 'vs-dark' : 'vs';
      this.monaco?.editor.setTheme(monacoTheme);
    });
  }

  ngOnInit() {}

  ngOnChanges(changes: SimpleChanges) {
    if (changes['code'] && this.editor) {
      const newCode = changes['code'].currentValue ?? '';
      if (this.editor.getValue() !== newCode) {
        this.editor.setValue(newCode);
      }
    }
  }

  async initMonaco() {
    try {
      const loader = (await import('@monaco-editor/loader')).default;
      const monaco = await loader.init();
      this.monaco = monaco;
      
      this.editor = monaco.editor.create(this.editorContainer.nativeElement, {
        value: this.code,
        language: this.language,
        theme: this.theme.isDarkMode() ? 'vs-dark' : 'vs',
        automaticLayout: true,
        minimap: { enabled: false },
        formatOnPaste: true,
        formatOnType: true,
        fontSize: 14,
        padding: { top: 16, bottom: 16 }
      });

      this.editor.onDidChangeModelContent(() => {
        const newValue = this.editor.getValue();
        this.codeChange.emit(newValue);
      });
    } catch (error) {
      console.error('Failed to load Monaco editor:', error);
    }
  }

  applyTemplateByIndex(index: number) {
    const template = this.templates[index];
    if (!template) return;
    this.selectedTemplateIndex = index;
    this.code = template.code;
    if (this.editor) {
      this.editor.setValue(template.code);
    }
    this.codeChange.emit(template.code);
  }

  applyTemplate(event: any) {
    const raw = event?.target?.value;
    if (raw === '' || raw === undefined || raw === null) return;
    const index = Number(raw);
    if (!Number.isNaN(index)) {
      this.applyTemplateByIndex(index);
    }
  }

  ngOnDestroy() {
    if (this.editor) {
      this.editor.dispose();
    }
  }
}
