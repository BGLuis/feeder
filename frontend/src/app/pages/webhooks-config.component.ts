import { Component, inject, OnInit, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { WebhooksService, Webhook } from '../core/services/webhooks.service';
import { ToastService } from '../core/services/toast.service';
import { CodeEditorComponent, CodeTemplate } from '../ui/atoms/code-editor.component';
import { WebhookRowComponent } from '../ui/molecules/webhook-row.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { ButtonComponent } from '../ui/atoms/button.component';
import { InputComponent } from '../ui/atoms/input.component';
import { SelectComponent, SelectOption } from '../ui/atoms/select.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { ModalComponent } from '../ui/organisms/modal.component';
import { LucideWebhook, LucidePlus } from '@lucide/angular';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { WebhookDeliveriesModalComponent } from './webhook-deliveries-modal.component';

const DEFAULT_PAYLOAD =
  '{\n  "event": "new_article",\n  "feed": "{{feed.name}}",\n  "article": {\n    "title": "{{item.title}}",\n    "url": "{{item.url}}",\n    "image": "{{item.imageUrl}}"\n  }\n}';

@Component({
  selector: 'app-webhooks-config',
  standalone: true,
  imports: [
    CommonModule,
    ReactiveFormsModule,
    CodeEditorComponent,
    WebhookRowComponent,
    AlertComponent,
    ButtonComponent,
    InputComponent,
    SelectComponent,
    EmptyStateComponent,
    ModalComponent,
    WebhookDeliveriesModalComponent,
    LucideWebhook,
    LucidePlus,
    TranslatePipe,
  ],
  template: `
    <section class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8">
      <div class="flex flex-col sm:flex-row sm:items-center justify-between mb-6 gap-4">
        <h2 class="text-heading-h2 font-medium text-text-primary flex items-center gap-2.5">
          <svg lucideWebhook class="w-5 h-5 text-icon-secondary"></svg>
          <span>{{ 'WEBHOOKS.TITLE' | translate }}</span>
        </h2>

        @if (!showForm()) {
          <app-button (click)="openCreateForm()" variant="primary" size="md">
            <svg lucidePlus class="w-4 h-4"></svg>
            <span>{{ 'WEBHOOKS.ADD' | translate }}</span>
          </app-button>
        }
      </div>

      <div class="flex flex-col gap-4">
        @if (webhooksService.error() && !showForm()) {
          <app-alert
            tone="danger"
            [title]="'COMMON.ERROR_LOADING_WEBHOOKS' | translate"
            [description]="webhooksService.error()!"
          >
            <div class="mt-3">
              <app-button (click)="webhooksService.loadWebhooks()" variant="secondary" size="sm">
                {{ 'COMMON.RETRY' | translate }}
              </app-button>
            </div>
          </app-alert>
        } @else if (webhooksService.webhooks().length === 0 && !showForm()) {
          <app-empty-state
            [title]="'WEBHOOKS.EMPTY_TITLE' | translate"
            [description]="'WEBHOOKS.EMPTY_DESC' | translate"
          >
            <div action>
              <app-button (click)="openCreateForm()" variant="secondary" size="md">
                {{ 'WEBHOOKS.ADD_FIRST' | translate }}
              </app-button>
            </div>
          </app-empty-state>
        }

        <!-- Webhooks List -->
        @if (!showForm()) {
          <div class="flex flex-col gap-3">
            @for (webhook of webhooksService.webhooks(); track webhook.id) {
              <app-webhook-row
                [webhook]="webhook"
                [testing]="testing()"
                (test)="testWebhook(webhook)"
                (showDeliveries)="deliveriesOf.set(webhook)"
                (toggleActive)="toggleWebhook(webhook.id, $event)"
                (edit)="openEditForm($event)"
                (delete)="confirmDeleteId.set($event)"
              ></app-webhook-row>
            }
          </div>
        }

        <!-- Add / Edit Webhook Form -->
        @if (showForm()) {
          <form
            [formGroup]="webhookForm"
            (ngSubmit)="saveWebhook()"
            class="flex flex-col gap-5 p-6 bg-bg-field border border-border-default rounded-xl"
          >
            <h3 class="text-heading-h3 font-medium text-text-primary">
              {{ editingId() ? ('WEBHOOKS.EDIT_TITLE' | translate) : ('WEBHOOKS.ADD' | translate) }}
            </h3>

            <app-input
              inputId="webhook-url"
              type="url"
              formControlName="url"
              size="md"
              [monospace]="true"
              placeholder="https://api.example.com/webhook"
              [label]="'WEBHOOKS.TARGET_URL' | translate"
            ></app-input>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div class="flex flex-col gap-1.5">
                <span id="webhook-trigger-type-label" class="text-label text-text-primary">
                  {{ 'WEBHOOKS.TRIGGER_EVENT' | translate }}
                </span>
                <app-select
                  aria-labelledby="webhook-trigger-type-label"
                  [options]="triggerOptions"
                  [value]="webhookForm.get('triggerType')?.value"
                  (valueChange)="webhookForm.patchValue({ triggerType: $event })"
                ></app-select>
              </div>

              @if (webhookForm.get('triggerType')?.value !== 'ALL') {
                <app-input
                  inputId="webhook-trigger-value"
                  type="text"
                  formControlName="triggerValue"
                  size="md"
                  placeholder="e.g. 'tech' or source ID"
                  [label]="'WEBHOOKS.TRIGGER_VALUE' | translate"
                ></app-input>
              }
            </div>

            <app-input
              inputId="webhook-secret"
              type="text"
              formControlName="secret"
              size="md"
              [monospace]="true"
              [label]="'WEBHOOKS.SECRET_LABEL' | translate"
              [placeholder]="
                editingId()
                  ? ('WEBHOOKS.SECRET_KEEP_PLACEHOLDER' | translate)
                  : ('WEBHOOKS.SECRET_PLACEHOLDER' | translate)
              "
            ></app-input>

            <div class="flex flex-col gap-1.5">
              <span id="webhook-payload-label" class="text-label text-text-primary">
                {{ 'WEBHOOKS.PAYLOAD_TEMPLATE' | translate }}
              </span>
              <p ngNonBindable class="text-xs text-text-tertiary mb-1">
                Available variables: <code>{{item.title}}</code>, <code>{{item.url}}</code>,
                <code>{{item.content}}</code>, <code>{{item.imageUrl}}</code>, <code>{{feed.name}}</code>
              </p>
              <app-code-editor
                aria-labelledby="webhook-payload-label"
                title="Webhook Payload"
                language="json"
                height="220px"
                [code]="payloadCode"
                [templates]="webhookTemplates"
                (codeChange)="onPayloadChange($event)"
              ></app-code-editor>
            </div>

            @if (errorMessage()) {
              <app-alert tone="danger" [description]="errorMessage()"></app-alert>
            }

            <div class="flex items-center justify-end gap-3 mt-2">
              <app-button (click)="closeForm()" variant="ghost" size="md">
                {{ 'COMMON.CANCEL' | translate }}
              </app-button>
              <app-button
                (click)="saveWebhook()"
                [disabled]="webhookForm.invalid || loading()"
                variant="primary"
                size="md"
              >
                @if (loading()) {
                  <span
                    class="inline-block w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin mr-1.5"
                  ></span>
                  {{ 'COMMON.SAVING' | translate }}
                } @else {
                  {{ editingId() ? ('COMMON.SAVE_CHANGES' | translate) : ('WEBHOOKS.SAVE' | translate) }}
                }
              </app-button>
            </div>
          </form>
        }
      </div>
    </section>

    <app-webhook-deliveries-modal
      [webhook]="deliveriesOf()"
      (close)="closeDeliveries()"
    ></app-webhook-deliveries-modal>

    <!-- Delete Confirmation Modal -->
    <app-modal
      [open]="confirmDeleteId() !== null"
      [title]="'WEBHOOKS.DELETE_TITLE' | translate"
      [subtitle]="'WEBHOOKS.DELETE_CONFIRM' | translate"
      (close)="confirmDeleteId.set(null)"
    >
      <div footer class="flex items-center gap-3">
        <app-button variant="ghost" size="md" (click)="confirmDeleteId.set(null)">
          {{ 'COMMON.CANCEL' | translate }}
        </app-button>
        <app-button variant="danger" size="md" (click)="confirmDelete()">
          {{ 'COMMON.DELETE' | translate }}
        </app-button>
      </div>
    </app-modal>
  `,
})
export class WebhooksConfigComponent implements OnInit {
  webhooksService = inject(WebhooksService);
  private toast = inject(ToastService, { optional: true });
  private translate = inject(TranslateService);
  private fb = inject(FormBuilder);

  showForm = signal(false);
  editingId = signal<string | null>(null);
  confirmDeleteId = signal<string | null>(null);
  testing = signal(false);
  deliveriesOf = signal<Webhook | null>(null);
  loading = signal(false);
  errorMessage = signal('');

  webhookForm = this.fb.group({
    url: ['', [Validators.required, Validators.pattern(/^https?:\/\/.+/)]],
    secret: [''],
    triggerType: ['ALL'],
    triggerValue: [''],
  });

  readonly triggerOptions: SelectOption[] = [
    { label: 'All Feeds (Any new article)', value: 'ALL' },
    { label: 'Specific Tag', value: 'TAG' },
    { label: 'Specific Source/Feed', value: 'SOURCE' },
  ];

  payloadCode = DEFAULT_PAYLOAD;

  webhookTemplates: CodeTemplate[] = [
    {
      name: 'Default Payload',
      code: '{\n  "event": "new_article",\n  "feed": "{{feed.name}}",\n  "article": {\n    "title": "{{item.title}}",\n    "url": "{{item.url}}"\n  }\n}',
    },
    {
      name: 'Discord / Slack Webhook',
      code: '{\n  "content": "Novo artigo publicado em **{{feed.name}}**!\\n**{{item.title}}**\\n{{item.url}}"\n}',
    },
  ];

  ngOnInit() {
    this.webhooksService.loadWebhooks();
  }

  openCreateForm() {
    this.editingId.set(null);
    this.webhookForm.reset({ url: '', secret: '', triggerType: 'ALL', triggerValue: '' });
    this.payloadCode = DEFAULT_PAYLOAD;
    this.errorMessage.set('');
    this.showForm.set(true);
  }

  openEditForm(webhook: Webhook) {
    this.editingId.set(webhook.id);
    this.webhookForm.reset({
      url: webhook.url,
      secret: '',
      triggerType: webhook.triggerType,
      triggerValue: webhook.triggerValue || '',
    });
    this.payloadCode = webhook.payloadTemplate || DEFAULT_PAYLOAD;
    this.errorMessage.set('');
    this.showForm.set(true);
  }

  closeForm() {
    this.showForm.set(false);
    this.editingId.set(null);
    this.webhookForm.reset({ triggerType: 'ALL' });
  }

  onPayloadChange(code: string) {
    this.payloadCode = code;
  }

  async saveWebhook() {
    if (this.webhookForm.invalid) return;

    this.loading.set(true);
    this.errorMessage.set('');

    const val = this.webhookForm.value;
    const id = this.editingId();

    try {
      if (id) {
        await this.webhooksService.updateWebhook(id, {
          url: val.url!,
          ...(val.secret ? { secret: val.secret } : {}),
          triggerType: val.triggerType as Webhook['triggerType'],
          triggerValue: val.triggerType === 'ALL' ? null : val.triggerValue || null,
          payloadTemplate: this.payloadCode,
        });
        this.toast?.success(this.t('WEBHOOKS.UPDATED', 'Webhook updated'));
      } else {
        await this.webhooksService.createWebhook({
          url: val.url!,
          secret: val.secret || undefined,
          triggerType: val.triggerType as string,
          triggerValue: val.triggerValue || undefined,
          payloadTemplate: this.payloadCode,
        });
        this.toast?.success(this.t('WEBHOOKS.CREATED', 'Webhook created'));
      }

      this.closeForm();
    } catch (err: any) {
      this.errorMessage.set(err.error?.message || err.message || 'Failed to save webhook');
    } finally {
      this.loading.set(false);
    }
  }

  async toggleWebhook(id: string, active: boolean) {
    try {
      await this.webhooksService.updateWebhook(id, { isActive: active });
    } catch (err) {
      console.error(err);
    }
  }

  async testWebhook(webhook: Webhook) {
    // The button is only aria-disabled, so that it keeps the keyboard focus.
    if (this.testing()) return;
    this.testing.set(true);
    try {
      await this.webhooksService.testWebhook(webhook.id);
      this.toast?.info(this.t('WEBHOOKS.TEST_QUEUED', 'Test queued. The result will show up here.'));
      this.deliveriesOf.set(webhook);
    } catch (err: any) {
      this.toast?.error(this.t('WEBHOOKS.TEST_ERROR', 'Could not send the test'), {
        description: err.error?.message,
      });
    } finally {
      this.testing.set(false);
    }
  }

  closeDeliveries() {
    this.deliveriesOf.set(null);
    this.webhooksService.loadWebhooks();
  }

  async confirmDelete() {
    const id = this.confirmDeleteId();
    if (!id) return;
    this.confirmDeleteId.set(null);
    try {
      await this.webhooksService.deleteWebhook(id);
      this.toast?.info(this.t('WEBHOOKS.DELETED', 'Webhook removed'));
    } catch (err) {
      console.error(err);
      this.toast?.error(this.t('WEBHOOKS.DELETE_ERROR', 'Could not delete webhook'));
    }
  }

  private t(key: string, fallback: string): string {
    const res = this.translate.instant(key);
    return !res || res === key ? fallback : res;
  }
}
