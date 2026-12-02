import { ComponentFixture, TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideTranslateService } from '@ngx-translate/core';
import { AlertsComponent } from './alerts.component';
import { RuleBuilderModalComponent } from './rule-builder-modal.component';
import { AlertsService } from '../core/services/alerts.service';
import { FeedsService } from '../core/services/feeds.service';
import { WatchlistService } from '../core/services/watchlist.service';
import { WebhooksService } from '../core/services/webhooks.service';
import { ToastService } from '../core/services/toast.service';

describe('AlertsComponent & RuleBuilderModalComponent', () => {
  let alertsMock: any;
  let feedsMock: any;
  let watchlistMock: any;
  let webhooksMock: any;
  let toastMock: any;

  const sampleRules = [
    {
      id: 'rule-1',
      name: 'Critical Security CVEs',
      isActive: true,
      scopeType: 'TAG',
      scopeValue: 'security',
      matchMode: 'ALL',
      conditions: [
        { field: 'title', operator: 'contains', value: 'CVE' },
        { field: 'content', operator: 'regex', value: 'critical|RCE' },
      ],
      notifyInApp: true,
      webhookIds: ['wh-1'],
      matchCount: 4,
      lastMatchedAt: '2026-12-02T01:00:00Z',
    },
  ];

  beforeEach(async () => {
    alertsMock = {
      getRules: vi.fn().mockResolvedValue(sampleRules),
      createRule: vi.fn().mockResolvedValue({ ...sampleRules[0], id: 'rule-2', name: 'New Rule' }),
      updateRule: vi.fn().mockResolvedValue({ ...sampleRules[0], isActive: false }),
      deleteRule: vi.fn().mockResolvedValue(undefined),
      testRule: vi.fn().mockResolvedValue({
        matchCount: 2,
        samples: [
          {
            id: 'art-1',
            title: 'CVE-2026-1234 Critical RCE',
            url: 'https://sec.example.com/cve',
            sourceName: 'SecFeed',
          },
        ],
      }),
    };
    feedsMock = {
      getNotifications: vi.fn().mockResolvedValue({
        data: [
          {
            id: 'notif-1',
            kind: 'RULE',
            title: 'Matched Critical Security CVEs',
            body: 'CVE-2026-1234',
            url: 'https://sec.example.com/cve',
            sourceName: 'SecFeed',
            isRead: false,
            createdAt: '2026-12-02T01:05:00Z',
          },
          {
            id: 'notif-2',
            kind: 'FEED',
            title: 'Regular feed notice',
            isRead: false,
            createdAt: '2026-12-02T01:00:00Z',
          },
        ],
        unreadCount: 2,
        total: 2,
      }),
      getCustomFeeds: vi.fn().mockResolvedValue([]),
      getSubscriptions: vi.fn().mockResolvedValue([]),
      markNotificationRead: vi.fn().mockResolvedValue({ success: true, id: 'notif-1' }),
    };
    watchlistMock = {
      getMonitors: vi.fn().mockResolvedValue([]),
    };
    webhooksMock = {
      webhooks: signal([{ id: 'wh-1', url: 'https://hooks.example.com/alert' }]),
      loadWebhooks: vi.fn(),
    };
    toastMock = { success: vi.fn(), error: vi.fn() };

    await TestBed.configureTestingModule({
      imports: [AlertsComponent],
      providers: [
        provideTranslateService({ lang: 'en' }),
        { provide: AlertsService, useValue: alertsMock },
        { provide: FeedsService, useValue: feedsMock },
        { provide: WatchlistService, useValue: watchlistMock },
        { provide: WebhooksService, useValue: webhooksMock },
        { provide: ToastService, useValue: toastMock },
      ],
    }).compileComponents();
  });

  it('renders compound rules with condition pills and recent RULE/PAGE_DIFF triggers', async () => {
    const fixture: ComponentFixture<AlertsComponent> = TestBed.createComponent(AlertsComponent);
    const component = fixture.componentInstance;
    fixture.detectChanges();
    await component.loadAll();
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent as string;
    expect(text).toContain('Critical Security CVEs');
    expect(text).toContain('CVE');
    expect(text).toContain('critical|RCE');
    expect(text).toContain('Matched Critical Security CVEs');
    expect(component.recentTriggers().length).toBe(1);
  });

  it('supports adding conditions and dry-run testing against last 200 articles in RuleBuilderModalComponent', async () => {
    const modalFixture = TestBed.createComponent(RuleBuilderModalComponent);
    const modal = modalFixture.componentInstance;
    modalFixture.componentRef.setInput('open', true);
    modalFixture.detectChanges();

    modal.addCondition();
    modal.updateCondition(0, { field: 'title', operator: 'contains', value: 'CVE' });
    modal.updateCondition(1, { field: 'diff_number', operator: 'lt', value: '20' });
    modal.scopeType.set('WATCHLIST');
    modal.scopeValue.set('mon-1');

    await modal.onTestRule();
    modalFixture.detectChanges();

    expect(alertsMock.testRule).toHaveBeenCalledWith({
      scopeType: 'WATCHLIST',
      scopeValue: 'mon-1',
      matchMode: 'ALL',
      conditions: [
        { field: 'title', operator: 'contains', value: 'CVE' },
        { field: 'diff_number', operator: 'lt', value: '20' },
      ],
    });
    expect((modalFixture.nativeElement as HTMLElement).textContent).toContain(
      '2 matches in last 200 articles',
    );
  });
});
