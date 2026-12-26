import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ArticleCardComponent } from './article-card.component';
import { AlertComponent } from './alert.component';
import { StatCardComponent } from './stat-card.component';
import { SettingRowComponent } from './setting-row.component';
import { EmptyStateComponent } from './empty-state.component';
import { SkeletonComponent } from './skeleton.component';
import { SubscriptionRowComponent } from './subscription-row.component';
import { WebhookRowComponent } from './webhook-row.component';
import { DigestBatchCardComponent } from './digest-batch-card.component';
import { UpdateNoticeCardComponent } from './update-notice-card.component';
import { NotificationDrawerComponent } from './notification-drawer.component';
import { provideRouter } from '@angular/router';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../../public/i18n/en.json';

@Component({
  imports: [
    ArticleCardComponent,
    AlertComponent,
    StatCardComponent,
    SettingRowComponent,
    EmptyStateComponent,
    SkeletonComponent,
    SubscriptionRowComponent,
    WebhookRowComponent,
    DigestBatchCardComponent,
    UpdateNoticeCardComponent,
    NotificationDrawerComponent,
  ],
  template: `
    <app-article-card
      [article]="mockArticle"
      [density]="cardDensity()"
      [isRead]="cardRead()"
      (markRead)="onMarkRead($event)"
      (toggleSave)="onToggleSave($event)"
      (openLink)="openLinkEvents.push($event)"
      (feedbackChange)="feedbackEvents.push($event)"
      (watchDiff)="watchDiffEvents.push($event)"
      (openCluster)="clusterEvents.push($event)"
    />
    <app-alert tone="danger" title="Error" description="Something went wrong" [dismissible]="true" (dismiss)="alertDismissed = true" />
    <app-stat-card label="Active Subscriptions" [value]="42" delta="+12%" icon="rss" emphasis="highlight" link="/discover" linkText="Add feed" />
    <app-setting-row title="Private Feed" description="Hide from public" />
    <app-empty-state title="No articles found" description="Nothing here yet" />
    <app-skeleton variant="article" />
    <app-subscription-row [feed]="mockFeed" (refresh)="feedRefreshed = true" />
    <app-webhook-row [webhook]="mockWebhook" (toggleActive)="webhookToggled = $event" (edit)="webhookEdited = $event" />
    <app-digest-batch-card [article]="mockDigest" (viewAll)="digestOpened = $event" />
    <app-update-notice-card [article]="mockNotice" (openSource)="noticeOpened = $event" />
    <app-notification-drawer
      [open]="drawerOpen()"
      [notifications]="mockNotifications"
      [unreadCount]="1"
      (markAllRead)="allNotifRead = true"
    />
  `,
})
class TestHostComponent {
  mockArticle = {
    id: 1,
    title: 'Breaking Tech News',
    content: 'Full excerpt of breaking tech news...',
    url: 'https://example.com/article/1',
    publishedAt: new Date().toISOString(),
    source: { name: 'Tech Blog' },
  };
  mockFeed = {
    id: 1,
    customName: 'Custom Blog Name',
    tags: ['tech', 'news'],
    source: {
      url: 'https://tech.example.com/rss',
      consecutiveMisses: 0,
      lastFetchAt: new Date().toISOString(),
    },
  };
  mockWebhook = {
    id: 10,
    url: 'https://hooks.example.com/receive',
    isActive: true,
    triggerType: 'ALL',
    lastDeliveryAt: new Date().toISOString(),
    lastStatusCode: 200,
  };
  mockDigest: any = {
    id: 'dig-1',
    kind: 'DIGEST',
    title: 'Daily Tech · 3 new items',
    url: 'https://tech.example.com',
    publishedAt: new Date().toISOString(),
    source: { id: 's1', name: 'Daily Tech' },
    batchItems: [
      { title: 'Item One', url: 'https://tech.example.com/1' },
      { title: 'Item Two', url: 'https://tech.example.com/2' },
      { title: 'Item Three', url: 'https://tech.example.com/3' },
    ],
  };
  mockNotice: any = {
    id: 'not-1',
    kind: 'NOTICE',
    title: 'New updates detected on Changelog',
    url: 'https://changelog.example.com',
    publishedAt: new Date().toISOString(),
    source: { id: 's2', name: 'Changelog' },
    batchItems: [{ title: 'Should never render', url: 'https://should.not.render' }],
  };
  mockNotifications: any[] = [
    {
      id: 'n1',
      kind: 'RULE',
      title: 'CVE alert matched',
      body: 'Found match in title',
      url: 'https://example.com/cve',
      sourceName: 'Security Feed',
      isRead: false,
      createdAt: new Date().toISOString(),
    },
  ];
  drawerOpen = signal(false);
  digestOpened: any = null;
  noticeOpened: any = null;
  webhookEdited: any = null;
  allNotifRead = false;
  cardDensity = signal<'compact' | 'comfortable' | 'magazine'>('comfortable');
  cardRead = signal(false);
  readEvents: any[] = [];
  savedEvents: any[] = [];
  feedbackEvents: any[] = [];
  watchDiffEvents: any[] = [];
  openLinkEvents: any[] = [];
  clusterEvents: string[] = [];
  alertDismissed = false;
  feedRefreshed = false;
  webhookToggled = false;

  onMarkRead(a: any) {
    this.readEvents.push(a);
  }
  onToggleSave(a: any) {
    this.savedEvents.push(a);
  }
}

describe('molecules', () => {
  beforeEach(async () => {
    await TestBed.configureTestingModule({
      providers: [provideRouter([]), provideTranslateService({ lang: 'en' })],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
  });

  it('article-card renders its relative time with Intl.RelativeTimeFormat in the current language (pt)', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    const translate = TestBed.inject(TranslateService);
    translate.use('pt');
    const twoHoursAgo = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
    fixture.componentInstance.mockArticle = {
      ...fixture.componentInstance.mockArticle,
      publishedAt: twoHoursAgo,
    };
    fixture.detectChanges();

    const timeEl = fixture.nativeElement.querySelector('app-article-card time');
    expect(timeEl).toBeTruthy();
    expect(timeEl.textContent?.trim()).toContain('2 horas');
  });

  it('article-card shows emerald accent bar when unread, and changes text style when read', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    // When unread
    let accentBar = fixture.nativeElement.querySelector('app-article-card span.bg-emerald-500');
    expect(accentBar).toBeTruthy();
    expect(accentBar.classList.contains('scale-y-100')).toBe(true);

    const titleLink = fixture.nativeElement.querySelector('app-article-card h2 a') as HTMLAnchorElement;
    expect(titleLink.textContent?.trim()).toBe('Breaking Tech News');
    expect(titleLink.classList.contains('text-text-primary')).toBe(true);

    // Flip to read
    fixture.componentInstance.cardRead.set(true);
    fixture.detectChanges();

    accentBar = fixture.nativeElement.querySelector('app-article-card span.bg-emerald-500');
    expect(accentBar.classList.contains('scale-y-0')).toBe(true);
    expect(titleLink.classList.contains('text-text-secondary')).toBe(true);
  });

  it('article-card emits markRead and toggleSave events', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const buttons = fixture.nativeElement.querySelectorAll('app-article-card button');
    // Button 0: bookmark, Button 1: markRead
    (buttons[0] as HTMLButtonElement).click();
    (buttons[1] as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(fixture.componentInstance.savedEvents.length).toBe(1);
    expect(fixture.componentInstance.readEvents.length).toBe(1);
  });

  it('opening an article emits only openLink: markRead is a toggle and would flip a read article to unread', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const title = fixture.nativeElement.querySelector('app-article-card h2 a') as HTMLElement;
    title.addEventListener('click', (e) => e.preventDefault());
    title.click();

    expect(fixture.componentInstance.openLinkEvents.length).toBe(1);
    expect(fixture.componentInstance.readEvents.length).toBe(0);
  });

  it('alert renders title, description, and handles dismiss', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const alertEl = fixture.nativeElement.querySelector('app-alert') as HTMLElement;
    expect(alertEl.textContent).toContain('Error');
    expect(alertEl.textContent).toContain('Something went wrong');

    const dismissBtn = alertEl.querySelector('button') as HTMLButtonElement;
    expect(dismissBtn).toBeTruthy();
    dismissBtn.click();
    expect(fixture.componentInstance.alertDismissed).toBe(true);
  });

  it('stat-card displays display-stat number and label', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const statEl = fixture.nativeElement.querySelector('app-stat-card') as HTMLElement;
    expect(statEl.textContent).toContain('Active Subscriptions');
    expect(statEl.textContent).toContain('42');
    expect(statEl.textContent).toContain('+12%');
  });

  it('subscription-row displays feed title, synced status, and emits events', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('app-subscription-row') as HTMLElement;
    expect(row.textContent).toContain('Custom Blog Name');
    expect(row.textContent).toContain('Synced');

    const refreshBtn = row.querySelector('button[title="Force sync"]') as HTMLButtonElement;
    expect(refreshBtn).toBeTruthy();
    refreshBtn.click();
    expect(fixture.componentInstance.feedRefreshed).toBe(true);
  });

  it('subscription-row does not render external Google favicon and falls back to source-mark initial', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('app-subscription-row') as HTMLElement;
    const img = row.querySelector('app-source-mark img') as HTMLImageElement | null;
    if (img) {
      expect(img.src.startsWith(window.location.origin) || img.src.startsWith('/')).toBe(true);
    } else {
      expect(img).toBeNull();
      const initialSpan = row.querySelector('app-source-mark span');
      expect(initialSpan?.textContent?.trim()).toBe('C');
    }
  });

  it('webhook-row displays target url, active badge, and toggle switch', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const row = fixture.nativeElement.querySelector('app-webhook-row') as HTMLElement;
    expect(row.textContent).toContain('https://hooks.example.com/receive');
    expect(row.textContent).toContain('Active');

    const toggle = row.querySelector('[role="switch"]') as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    toggle.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.webhookToggled).toBe(false);
    expect(row.textContent).toContain('HTTP 200');

    const editBtn = row.querySelector('button[title="Edit"]') as HTMLButtonElement;
    expect(editBtn).toBeTruthy();
    editBtn.click();
    expect(fixture.componentInstance.webhookEdited?.id).toBe(10);
  });

  it('digest-batch-card renders preview chips and View all N items', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('app-digest-batch-card') as HTMLElement;
    expect(card.textContent).toContain('Batch digest');
    expect(card.textContent).toContain('Item One');
    expect(card.textContent).toContain('View all 3 items');
  });

  it('update-notice-card shows notice only and renders NO item list', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('app-update-notice-card') as HTMLElement;
    expect(card.textContent).toContain('Notice only · no items parsed');
    expect(card.textContent).toContain('Open source');
    expect(card.textContent).not.toContain('Should never render');
  });

  it('article-card renders reading time, summary, cluster chip, YAKE/NER tags, and emits feedback/watchDiff', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.componentInstance.mockArticle = {
      ...fixture.componentInstance.mockArticle,
      extractiveSummary: ['Sentence one.', 'Sentence two.'],
      clusterId: 'cl-1',
      clusterCount: 4,
      autoTags: ['rust', 'compiler'],
      entities: [{ text: 'Mozilla', label: 'ORG' }],
    } as any;
    fixture.detectChanges();

    const card = fixture.nativeElement.querySelector('app-article-card') as HTMLElement;
    expect(card.textContent).toContain('1 min read');
    expect(card.textContent).toContain('Read full post');
    expect(card.textContent).toContain('Extractive Summary (TextRank)');
    expect(card.textContent).toContain('Clustered (+3 sources)');
    expect(card.textContent).toContain('#rust');
    expect(card.textContent).toContain('Mozilla');

    const buttons = Array.from(card.querySelectorAll('button')) as HTMLButtonElement[];
    buttons.find((b) => b.textContent?.includes('Clustered'))?.click();
    buttons.find((b) => b.textContent?.includes('Relevant'))?.click();
    buttons.find((b) => b.textContent?.includes('Watch diff'))?.click();
    fixture.detectChanges();

    expect(fixture.componentInstance.clusterEvents).toEqual(['cl-1']);
    expect(fixture.componentInstance.feedbackEvents[0]?.feedback).toBe('RELEVANT');
    expect(fixture.componentInstance.watchDiffEvents.length).toBe(1);
  });

  it('notification-drawer renders notifications and emits markAllRead', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.componentInstance.drawerOpen.set(true);
    fixture.detectChanges();

    const drawer = fixture.nativeElement.querySelector('app-notification-drawer') as HTMLElement;
    expect(drawer.textContent).toContain('Notifications');
    expect(drawer.textContent).toContain('CVE alert matched');
    const markAllBtn = Array.from(drawer.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Mark all read'),
    ) as HTMLButtonElement;
    expect(markAllBtn).toBeTruthy();
    markAllBtn.click();
    expect(fixture.componentInstance.allNotifRead).toBe(true);
  });

  it('stat-card supports inverse highlight emphasis and Lucide icon', () => {
    const fixture = TestBed.createComponent(TestHostComponent);
    fixture.detectChanges();

    const statCard = fixture.nativeElement.querySelector('app-stat-card > div') as HTMLElement;
    expect(statCard.classList.contains('bg-bg-inverse')).toBe(true);
    expect(statCard.querySelector('svg[lucideRss]')).toBeTruthy();
  });
});
