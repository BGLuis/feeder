import {
  BeforeApplicationShutdown,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Browser, chromium } from 'playwright';
import { Repository } from 'typeorm';
import { AlertsService } from '../alerts/alerts.service';
import { extractNumericValue } from '../alerts/rule-evaluator';
import { assertUrlAllowed, safeFetch } from '../common/net/ssrf-guard';
import { computeSha256, computeUnifiedDiffLines } from './diff-utils';
import { CreateMonitorDto } from './dto/watchlist.dto';
import { PageChangeSnapshot } from './entities/page-change-snapshot.entity';
import { PageMonitor } from './entities/page-monitor.entity';
import { extractTextFromHtml } from './html-extractor';

const FETCH_TIMEOUT_MS = 15_000;
const NAV_TIMEOUT_MS = 30_000;
const MAX_HTML_BYTES = 5 * 1024 * 1024;
const MAX_STORED_TEXT = 60_000;
const DUE_BATCH_SIZE = 50;

function fallbackTitleFromUrl(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname || rawUrl.slice(0, 120);
  } catch {
    return rawUrl.slice(0, 120);
  }
}

@Injectable()
export class WatchlistService implements BeforeApplicationShutdown {
  private readonly logger = new Logger(WatchlistService.name);
  private browser: Browser | null = null;
  private browserPromise: Promise<Browser> | null = null;
  private isShuttingDown = false;

  constructor(
    @InjectRepository(PageMonitor)
    private readonly monitorRepository: Repository<PageMonitor>,
    @InjectRepository(PageChangeSnapshot)
    private readonly snapshotRepository: Repository<PageChangeSnapshot>,
    private readonly config: ConfigService,
    @Optional()
    private readonly alertsService?: AlertsService,
  ) {}

  async beforeApplicationShutdown(): Promise<void> {
    this.isShuttingDown = true;
    if (this.browser) {
      await this.browser.close().catch(() => undefined);
      this.browser = null;
    }
  }

  private get allowedHosts(): string | undefined {
    return this.config.get<string>('SSRF_ALLOWED_HOSTS');
  }

  private async getBrowser(): Promise<Browser> {
    if (this.isShuttingDown) {
      throw new Error('Cannot launch browser during shutdown');
    }
    if (this.browser?.isConnected()) return this.browser;
    if (!this.browserPromise) {
      this.browserPromise = chromium
        .launch()
        .then((b) => {
          this.browser = b;
          this.browserPromise = null;
          return b;
        })
        .catch((err) => {
          this.browserPromise = null;
          throw err;
        });
    }
    return this.browserPromise;
  }

  async findAll(
    userId: string,
    filter?: 'all' | 'changed' | 'unchanged',
  ): Promise<PageMonitor[]> {
    const where: any = { user: { id: userId } };
    if (filter === 'changed') where.hasUnseenDiff = true;
    if (filter === 'unchanged') where.hasUnseenDiff = false;
    return this.monitorRepository.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async create(userId: string, dto: CreateMonitorDto): Promise<PageMonitor> {
    const monitor = new PageMonitor();
    monitor.user = { id: userId } as any;
    monitor.articleId = dto.articleId ?? null;
    monitor.title = dto.title?.trim() || fallbackTitleFromUrl(dto.url);
    monitor.url = dto.url;
    monitor.cssSelector = dto.cssSelector?.trim() || null;
    monitor.mode = dto.mode ?? 'TEXT';
    monitor.useBrowser = dto.useBrowser ?? false;
    monitor.checkIntervalMinutes = dto.checkIntervalMinutes ?? 60;
    monitor.lastText = null;
    monitor.lastHash = null;
    monitor.lastCheckedAt = null;
    monitor.nextCheckAt = new Date();
    monitor.hasUnseenDiff = false;
    monitor.lastChangedAt = null;

    return this.monitorRepository.save(monitor);
  }

  async remove(
    userId: string,
    monitorId: string,
  ): Promise<{ deleted: boolean }> {
    const res = await this.monitorRepository.delete({
      id: monitorId,
      user: { id: userId } as any,
    });
    if (!res.affected) {
      throw new NotFoundException('Monitor not found');
    }
    return { deleted: true };
  }

  async getDiff(userId: string, monitorId: string) {
    const monitor = await this.monitorRepository.findOne({
      where: { id: monitorId, user: { id: userId } as any },
    });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }
    const snapshots = await this.snapshotRepository.find({
      where: { monitor: { id: monitor.id } as any },
      order: { detectedAt: 'DESC' },
      take: 20,
    });
    return {
      monitor,
      snapshots,
      latestSnapshot: snapshots[0] ?? null,
    };
  }

  async markSeen(userId: string, monitorId: string) {
    const monitor = await this.monitorRepository.findOne({
      where: { id: monitorId, user: { id: userId } as any },
    });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }
    monitor.hasUnseenDiff = false;
    await this.monitorRepository.update(monitor.id, { hasUnseenDiff: false });
    return { ...monitor, success: true };
  }

  async checkMonitorById(userId: string, monitorId: string) {
    const monitor = await this.monitorRepository.findOne({
      where: { id: monitorId, user: { id: userId } as any },
      relations: { user: true },
    });
    if (!monitor) {
      throw new NotFoundException('Monitor not found');
    }
    return this.checkMonitor(monitor, userId);
  }

  async checkMonitor(monitor: PageMonitor, explicitUserId?: string) {
    const html = monitor.useBrowser
      ? await this.fetchWithBrowser(monitor.url)
      : await this.fetchWithHttp(monitor.url);

    const rawText = extractTextFromHtml(html, monitor.cssSelector);
    const parsedNum =
      monitor.mode === 'NUMBER' ? extractNumericValue(rawText) : null;
    const normalizedText = (
      monitor.mode === 'NUMBER' && parsedNum !== null
        ? String(parsedNum)
        : rawText
    ).slice(0, MAX_STORED_TEXT);

    const newHash = computeSha256(normalizedText);
    const now = new Date();
    const intervalMs = (monitor.checkIntervalMinutes || 60) * 60_000;
    const nextCheckAt = new Date(now.getTime() + intervalMs);

    if (!monitor.lastHash) {
      monitor.lastText = normalizedText;
      monitor.lastHash = newHash;
      monitor.lastCheckedAt = now;
      monitor.nextCheckAt = nextCheckAt;
      const saved = await this.monitorRepository.save(monitor);
      return {
        ...saved,
        changed: false,
        isBaseline: true,
        monitor: saved,
        snapshot: null,
      };
    }

    if (monitor.lastHash === newHash) {
      monitor.lastCheckedAt = now;
      monitor.nextCheckAt = nextCheckAt;
      const saved = await this.monitorRepository.save(monitor);
      return {
        ...saved,
        changed: false,
        isBaseline: false,
        monitor: saved,
        snapshot: null,
      };
    }

    const previousText = monitor.lastText ?? '';
    const diffLines = computeUnifiedDiffLines(previousText, normalizedText);

    const snapshot = new PageChangeSnapshot();
    snapshot.monitor = monitor;
    snapshot.previousText = previousText;
    snapshot.newText = normalizedText;
    snapshot.diffLines = diffLines;
    const savedSnapshot = await this.snapshotRepository.save(snapshot);

    monitor.lastText = normalizedText;
    monitor.lastHash = newHash;
    monitor.lastCheckedAt = now;
    monitor.nextCheckAt = nextCheckAt;
    monitor.hasUnseenDiff = true;
    monitor.lastChangedAt = now;
    const savedMonitor = await this.monitorRepository.save(monitor);

    const ownerUserId = explicitUserId ?? monitor.user?.id;
    if (ownerUserId && this.alertsService) {
      await this.alertsService.createNotification(ownerUserId, {
        kind: 'PAGE_DIFF',
        title: `Page changed: ${monitor.title}`,
        body: diffLines.slice(0, 8).join('\n') || 'Content changed',
        url: monitor.url,
        sourceName: monitor.title,
      });

      await this.alertsService.evaluateForWatchlistDiff(ownerUserId, {
        monitorId: monitor.id,
        title: monitor.title,
        url: monitor.url,
        diffText: normalizedText,
        diffNumber: parsedNum,
      });
    }

    return {
      ...savedMonitor,
      changed: true,
      isBaseline: false,
      monitor: savedMonitor,
      snapshot: savedSnapshot,
    };
  }

  async checkDueMonitors(): Promise<{ checked: number; changed: number }> {
    const now = new Date();
    const due = await this.monitorRepository
      .createQueryBuilder('monitor')
      .leftJoinAndSelect('monitor.user', 'user')
      .where('monitor.nextCheckAt <= :now OR monitor.nextCheckAt IS NULL', {
        now,
      })
      .orderBy('monitor.nextCheckAt', 'ASC')
      .take(DUE_BATCH_SIZE)
      .getMany();

    let changed = 0;
    for (const monitor of due) {
      try {
        const res = await this.checkMonitor(monitor);
        if (res.changed) changed++;
      } catch (err) {
        this.logger.warn(
          `Watchlist check failed for monitor ${monitor.id} (${monitor.url}): ${(err as Error).message}`,
        );
      }
    }
    return { checked: due.length, changed };
  }

  private async fetchWithHttp(url: string): Promise<string> {
    await assertUrlAllowed(url, this.allowedHosts);
    const res = await safeFetch(
      url,
      {
        headers: {
          accept: 'text/html,application/xhtml+xml,text/plain,*/*',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      },
      this.allowedHosts,
    );
    if (!res.ok) {
      throw new Error(`Watchlist URL ${url} responded ${res.status}`);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength > MAX_HTML_BYTES) {
      return buf.subarray(0, MAX_HTML_BYTES).toString('utf8');
    }
    return buf.toString('utf8');
  }

  private async fetchWithBrowser(url: string): Promise<string> {
    await assertUrlAllowed(url, this.allowedHosts);
    const browser = await this.getBrowser();
    const context = await browser.newContext({ serviceWorkers: 'block' });
    context.setDefaultTimeout(NAV_TIMEOUT_MS);
    try {
      const page = await context.newPage();
      const response = await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: NAV_TIMEOUT_MS,
      });
      if (response && !response.ok() && response.status() >= 400) {
        throw new Error(`Watchlist URL ${url} responded ${response.status()}`);
      }
      return await page.content();
    } finally {
      await context.close().catch(() => undefined);
    }
  }
}
