import { Component, effect, inject, input, output, signal } from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { catchError, EMPTY, exhaustMap, timer } from 'rxjs';
import { Webhook, WebhookDelivery, WebhooksService } from '../core/services/webhooks.service';
import { BadgeComponent } from '../ui/atoms/badge.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { EmptyStateComponent } from '../ui/molecules/empty-state.component';
import { SkeletonComponent } from '../ui/molecules/skeleton.component';
import { ModalComponent } from '../ui/organisms/modal.component';

// Deliveries and their retries happen in a queue, so the open list keeps asking.
const POLL_MS = 3_000;

@Component({
  selector: 'app-webhook-deliveries-modal',
  standalone: true,
  imports: [
    TranslatePipe,
    BadgeComponent,
    AlertComponent,
    EmptyStateComponent,
    SkeletonComponent,
    ModalComponent,
  ],
  template: `
    <app-modal
      [open]="webhook() !== null"
      [title]="'WEBHOOKS.DELIVERIES' | translate"
      (close)="close.emit()"
    >
      <p class="font-mono text-xs text-text-tertiary break-all mb-4">{{ webhook()?.url }}</p>

      @if (failed()) {
        <app-alert
          tone="danger"
          [description]="'WEBHOOKS.DELIVERIES_ERROR' | translate"
        ></app-alert>
      }

      @if (deliveries(); as list) {
        <ul class="flex flex-col divide-y divide-border-subtle">
          @for (delivery of list; track delivery.id) {
            <li class="py-3 flex flex-col gap-1">
              <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-text-tertiary">
                <app-badge
                  [label]="
                    delivery.statusCode === null
                      ? ('WEBHOOKS.NO_RESPONSE' | translate)
                      : 'HTTP ' + delivery.statusCode
                  "
                  [tone]="isSuccess(delivery) ? 'accent' : 'danger'"
                ></app-badge>
                <span>{{ delivery.durationMs }} ms</span>
                <time class="ml-auto" [attr.datetime]="delivery.createdAt">
                  {{ formatDate(delivery.createdAt) }}
                </time>
              </div>
              @if (delivery.error) {
                <p class="text-xs text-text-danger wrap-break-word">{{ delivery.error }}</p>
              }
            </li>
          } @empty {
            <li>
              <app-empty-state
                [title]="'WEBHOOKS.DELIVERIES_EMPTY_TITLE' | translate"
                [description]="'WEBHOOKS.DELIVERIES_EMPTY_DESC' | translate"
              ></app-empty-state>
            </li>
          }
        </ul>
      } @else if (!failed()) {
        <app-skeleton variant="row"></app-skeleton>
      }
    </app-modal>
  `,
})
export class WebhookDeliveriesModalComponent {
  private webhooksService = inject(WebhooksService);

  webhook = input<Webhook | null>(null);
  close = output<void>();

  deliveries = signal<WebhookDelivery[] | null>(null);
  failed = signal(false);

  constructor() {
    effect((onCleanup) => {
      const webhook = this.webhook();
      this.deliveries.set(null);
      this.failed.set(false);
      if (!webhook) return;

      const polling = timer(0, POLL_MS)
        .pipe(
          exhaustMap(() =>
            this.webhooksService.getDeliveries(webhook.id).pipe(
              catchError(() => {
                this.failed.set(true);
                return EMPTY;
              }),
            ),
          ),
        )
        .subscribe((list) => {
          this.deliveries.set(list);
          this.failed.set(false);
        });
      onCleanup(() => polling.unsubscribe());
    });
  }

  isSuccess(delivery: WebhookDelivery): boolean {
    return delivery.statusCode !== null && delivery.statusCode >= 200 && delivery.statusCode < 300;
  }

  formatDate(value: string): string {
    return new Date(value).toLocaleString([], {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
  }
}
