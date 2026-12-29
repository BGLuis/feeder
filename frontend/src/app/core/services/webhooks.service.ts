import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom, Observable } from 'rxjs';
import { API_BASE_URL } from '../api.token';

export interface Webhook {
  id: string;
  url: string;
  // The signing secret is write-only: sent on create/update, never returned.
  isActive: boolean;
  triggerType: 'ALL' | 'TAG' | 'SOURCE';
  triggerValue: string | null;
  payloadTemplate: string | null;
  lastDeliveryAt?: string | null;
  lastStatusCode?: number | null;
  lastError?: string | null;
  updatedAt?: string;
}

export interface WebhookDelivery {
  id: string;
  statusCode: number | null;
  durationMs: number;
  error: string | null;
  createdAt: string;
}

@Injectable({
  providedIn: 'root',
})
export class WebhooksService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/webhooks`;

  webhooks = signal<Webhook[]>([]);
  error = signal<string | null>(null);
  loading = signal<boolean>(false);

  async loadWebhooks() {
    this.loading.set(true);
    this.error.set(null);
    this.http.get<Webhook[]>(this.apiUrl).subscribe({
      next: (data) => {
        this.webhooks.set(data || []);
        this.loading.set(false);
      },
      error: (err) => {
        console.error('Error loading webhooks', err);
        this.error.set('Failed to load webhooks');
        this.loading.set(false);
      },
    });
  }

  async createWebhook(data: {
    url: string;
    secret?: string;
    triggerType: string;
    triggerValue?: string;
    payloadTemplate?: string;
  }) {
    return new Promise((resolve, reject) => {
      this.http.post(this.apiUrl, data).subscribe({
        next: (res) => {
          this.loadWebhooks();
          resolve(res);
        },
        error: (err) => reject(err),
      });
    });
  }

  async updateWebhook(id: string, data: Partial<Webhook> & { secret?: string }) {
    return new Promise((resolve, reject) => {
      this.http.put(`${this.apiUrl}/${id}`, data).subscribe({
        next: (res) => {
          this.loadWebhooks();
          resolve(res);
        },
        error: (err) => reject(err),
      });
    });
  }

  /** Resolves when the test is queued; its outcome shows up in the deliveries. */
  async testWebhook(id: string) {
    await firstValueFrom(this.http.post(`${this.apiUrl}/${id}/test`, {}));
  }

  getDeliveries(id: string): Observable<WebhookDelivery[]> {
    return this.http.get<WebhookDelivery[]>(`${this.apiUrl}/${id}/deliveries`);
  }

  async deleteWebhook(id: string) {
    return new Promise((resolve, reject) => {
      this.http.delete(`${this.apiUrl}/${id}`).subscribe({
        next: (res) => {
          this.loadWebhooks();
          resolve(res);
        },
        error: (err) => reject(err),
      });
    });
  }
}
