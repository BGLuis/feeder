import { ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { assertUrlAllowed, safeFetch } from '../common/net/ssrf-guard';
import { computeUnifiedDiffLines } from './diff-utils';
import { PageChangeSnapshot } from './entities/page-change-snapshot.entity';
import { PageMonitor } from './entities/page-monitor.entity';
import { extractTextFromHtml } from './html-extractor';
import { WatchlistService } from './watchlist.service';

const launchMock = jest.fn();
jest.mock('playwright', () => ({
  chromium: { launch: (...a: any[]) => launchMock(...a) },
}));

jest.mock('../common/net/ssrf-guard', () => {
  const actual = jest.requireActual('../common/net/ssrf-guard');
  return {
    ...actual,
    safeFetch: jest.fn(),
    assertUrlAllowed: jest.fn(),
  };
});

const safeFetchMock = safeFetch as jest.MockedFunction<typeof safeFetch>;
const assertUrlAllowedMock = assertUrlAllowed as jest.MockedFunction<
  typeof assertUrlAllowed
>;

describe('WatchlistService, HTML Extractor & Diff Snapshots', () => {
  let service: WatchlistService;
  let monitorRepo: any;
  let snapshotRepo: any;
  let alertsService: any;

  beforeEach(async () => {
    assertUrlAllowedMock.mockResolvedValue(new URL('https://shop.example/p'));
    monitorRepo = {
      find: jest.fn().mockResolvedValue([]),
      findOne: jest.fn().mockResolvedValue(null),
      save: jest
        .fn()
        .mockImplementation((m) => Promise.resolve({ id: 'mon-1', ...m })),
      update: jest.fn().mockResolvedValue({ affected: 1 }),
      delete: jest.fn().mockResolvedValue({ affected: 1 }),
      createQueryBuilder: jest.fn(),
    };
    snapshotRepo = {
      find: jest.fn().mockResolvedValue([]),
      save: jest
        .fn()
        .mockImplementation((s) => Promise.resolve({ id: 'snap-1', ...s })),
    };
    alertsService = {
      createNotification: jest.fn().mockResolvedValue(undefined),
      evaluateForWatchlistDiff: jest.fn().mockResolvedValue([]),
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        WatchlistService,
        { provide: getRepositoryToken(PageMonitor), useValue: monitorRepo },
        {
          provide: getRepositoryToken(PageChangeSnapshot),
          useValue: snapshotRepo,
        },
        { provide: ConfigService, useValue: { get: () => undefined } },
        { provide: AlertsService, useValue: alertsService },
      ],
    }).compile();

    service = module.get(WatchlistService);
  });

  afterEach(() => jest.clearAllMocks());

  describe('HTML extractor & unified diff', () => {
    it('extracts targeted selector text and ignores script/style tags', () => {
      const html = `
        <html>
          <head><style>.price { color: red; }</style></head>
          <body>
            <div id="main">
              <span class="price" data-raw="89.90">$89.90</span>
              <script>console.log('ignored')</script>
            </div>
          </body>
        </html>
      `;
      expect(extractTextFromHtml(html, '#main > span.price')).toBe('$89.90');
      expect(extractTextFromHtml(html, '.price@data-raw')).toBe('89.90');
    });

    it('computes unified +/- diff lines between versions', () => {
      const diff = computeUnifiedDiffLines(
        'Line 1\nPrice: $120.00\nIn stock',
        'Line 1\nPrice: $89.90\nIn stock',
      );
      expect(diff).toEqual([
        '  Line 1',
        '- Price: $120.00',
        '+ Price: $89.90',
        '  In stock',
      ]);
    });
  });

  describe('checkMonitor lifecycle', () => {
    it('captures initial baseline without creating a diff snapshot', async () => {
      safeFetchMock.mockResolvedValue({
        ok: true,
        status: 200,
        arrayBuffer: async () =>
          Buffer.from('<div><p class="status">v1.0</p></div>'),
      } as unknown as Response);

      const monitor: PageMonitor = {
        id: 'mon-1',
        user: { id: 'u1' } as any,
        title: 'Release Page',
        url: 'https://shop.example/p',
        cssSelector: '.status',
        mode: 'TEXT',
        useBrowser: false,
        checkIntervalMinutes: 60,
        lastText: null,
        lastHash: null,
        hasUnseenDiff: false,
      } as PageMonitor;

      const res = await service.checkMonitor(monitor);

      expect(res.isBaseline).toBe(true);
      expect(res.changed).toBe(false);
      expect(monitor.lastText).toBe('v1.0');
      expect(monitor.lastHash).toMatch(/^[a-f0-9]{64}$/);
      expect(snapshotRepo.save).not.toHaveBeenCalled();
      expect(alertsService.createNotification).not.toHaveBeenCalled();
    });

    it('saves PageChangeSnapshot, notifies, and evaluates numeric AlertRules on change', async () => {
      const firstHtml = '<div><span class="price">$120.00</span></div>';
      const secondHtml = '<div><span class="price">$89.90</span></div>';

      safeFetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from(firstHtml),
      } as unknown as Response);

      const monitor: PageMonitor = {
        id: 'mon-1',
        user: { id: 'u1' } as any,
        title: 'NVMe SSD',
        url: 'https://shop.example/p',
        cssSelector: '.price',
        mode: 'NUMBER',
        useBrowser: false,
        checkIntervalMinutes: 30,
        lastText: null,
        lastHash: null,
        hasUnseenDiff: false,
      } as PageMonitor;

      await service.checkMonitor(monitor);
      expect(monitor.lastText).toBe('120');

      safeFetchMock.mockResolvedValueOnce({
        ok: true,
        status: 200,
        arrayBuffer: async () => Buffer.from(secondHtml),
      } as unknown as Response);

      const res = await service.checkMonitor(monitor);

      expect(res.changed).toBe(true);
      expect(monitor.hasUnseenDiff).toBe(true);
      expect(monitor.lastText).toBe('89.9');
      expect(snapshotRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({
          previousText: '120',
          newText: '89.9',
          diffLines: ['- 120', '+ 89.9'],
        }),
      );
      expect(alertsService.createNotification).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({
          kind: 'PAGE_DIFF',
          url: 'https://shop.example/p',
        }),
      );
      expect(alertsService.evaluateForWatchlistDiff).toHaveBeenCalledWith(
        'u1',
        expect.objectContaining({
          monitorId: 'mon-1',
          diffNumber: 89.9,
        }),
      );
    });

    it('uses Playwright when useBrowser is true', async () => {
      const page = {
        goto: jest
          .fn()
          .mockResolvedValue({ ok: () => true, status: () => 200 }),
        content: jest
          .fn()
          .mockResolvedValue(
            '<html><body><div id="val">Rendered JS</div></body></html>',
          ),
      };
      const context = {
        newPage: jest.fn().mockResolvedValue(page),
        setDefaultTimeout: jest.fn(),
        close: jest.fn().mockResolvedValue(undefined),
      };
      launchMock.mockResolvedValue({
        isConnected: () => true,
        newContext: jest.fn().mockResolvedValue(context),
        close: jest.fn().mockResolvedValue(undefined),
      });

      const monitor: PageMonitor = {
        id: 'mon-js',
        user: { id: 'u1' } as any,
        title: 'SPA Price',
        url: 'https://spa.example/p',
        cssSelector: '#val',
        mode: 'TEXT',
        useBrowser: true,
        checkIntervalMinutes: 60,
        lastText: null,
        lastHash: null,
        hasUnseenDiff: false,
      } as PageMonitor;

      await service.checkMonitor(monitor);

      expect(safeFetchMock).not.toHaveBeenCalled();
      expect(monitor.lastText).toBe('Rendered JS');
    });

    it('marks monitor as seen and returns diff snapshots', async () => {
      const monitor = { id: 'mon-1', hasUnseenDiff: true };
      monitorRepo.findOne.mockResolvedValue(monitor);
      snapshotRepo.find.mockResolvedValue([
        { id: 's1', diffLines: ['- old', '+ new'] },
      ]);

      const diffRes = await service.getDiff('u1', 'mon-1');
      expect(diffRes.snapshots).toHaveLength(1);
      expect(diffRes.latestSnapshot?.id).toBe('s1');

      const seenRes = await service.markSeen('u1', 'mon-1');
      expect(seenRes.hasUnseenDiff).toBe(false);
      expect(monitorRepo.update).toHaveBeenCalledWith('mon-1', {
        hasUnseenDiff: false,
      });
    });
  });
});
