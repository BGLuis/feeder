import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { API_BASE_URL } from '../api.token';

export type AlertScopeType = 'ALL' | 'CUSTOM_FEED' | 'TAG' | 'SOURCE' | 'WATCHLIST';
export type AlertMatchMode = 'ALL' | 'ANY';
export type AlertConditionField = 'title' | 'content' | 'url' | 'diff_text' | 'diff_number';
export type AlertConditionOperator =
  | 'contains'
  | 'not_contains'
  | 'equals'
  | 'regex'
  | 'not_regex'
  | 'gt'
  | 'lt';

export interface AlertCondition {
  field: AlertConditionField;
  operator: AlertConditionOperator;
  value: string;
}

export interface AlertRule {
  id: string;
  name: string;
  isActive: boolean;
  scopeType: AlertScopeType;
  scopeValue?: string | null;
  matchMode: AlertMatchMode;
  conditions: AlertCondition[];
  notifyInApp: boolean;
  webhookIds?: string[] | null;
  matchCount: number;
  lastMatchedAt?: string | null;
}

export interface CreateAlertRulePayload {
  name: string;
  isActive?: boolean;
  scopeType: AlertScopeType;
  scopeValue?: string | null;
  matchMode: AlertMatchMode;
  conditions: AlertCondition[];
  notifyInApp?: boolean;
  webhookIds?: string[] | null;
}

export type UpdateAlertRulePayload = Partial<CreateAlertRulePayload>;

export interface TestAlertRuleResponse {
  matchCount: number;
  samples: Array<{
    id: string;
    title: string;
    url: string;
    publishedAt?: string;
    sourceName?: string;
  }>;
}

@Injectable({ providedIn: 'root' })
export class AlertsService {
  private http = inject(HttpClient);
  private apiBaseUrl = inject(API_BASE_URL);
  private apiUrl = `${this.apiBaseUrl}/alerts`;

  rules = signal<AlertRule[]>([]);
  activeRulesCount = signal<number>(0);

  getRules(): Promise<AlertRule[]> {
    return firstValueFrom(this.http.get<AlertRule[]>(this.apiUrl)).then((items) => {
      const list = items || [];
      this.rules.set(list);
      this.activeRulesCount.set(list.filter((r) => r.isActive).length);
      return list;
    });
  }

  createRule(payload: CreateAlertRulePayload): Promise<AlertRule> {
    return firstValueFrom(this.http.post<AlertRule>(this.apiUrl, payload)).then((created) => {
      this.rules.update((list) => [created, ...list]);
      this.activeRulesCount.set(this.rules().filter((r) => r.isActive).length);
      return created;
    });
  }

  updateRule(id: string, payload: UpdateAlertRulePayload): Promise<AlertRule> {
    return firstValueFrom(this.http.patch<AlertRule>(`${this.apiUrl}/${id}`, payload)).then(
      (updated) => {
        this.rules.update((list) => list.map((r) => (r.id === id ? updated : r)));
        this.activeRulesCount.set(this.rules().filter((r) => r.isActive).length);
        return updated;
      },
    );
  }

  deleteRule(id: string): Promise<void> {
    return firstValueFrom(this.http.delete<void>(`${this.apiUrl}/${id}`)).then(() => {
      this.rules.update((list) => list.filter((r) => r.id !== id));
      this.activeRulesCount.set(this.rules().filter((r) => r.isActive).length);
    });
  }

  testRule(payload: Partial<CreateAlertRulePayload>): Promise<TestAlertRuleResponse> {
    return firstValueFrom(
      this.http.post<TestAlertRuleResponse>(`${this.apiUrl}/test`, payload),
    );
  }
}
