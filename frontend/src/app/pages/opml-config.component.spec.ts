import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideTranslateService, TranslateService } from '@ngx-translate/core';
import enJson from '../../../public/i18n/en.json';
import { OpmlConfigComponent } from './opml-config.component';

describe('OpmlConfigComponent', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [OpmlConfigComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideTranslateService({ lang: 'en' }),
      ],
    }).compileComponents();
    const translate = TestBed.inject(TranslateService);
    translate.setTranslation('en', enJson);
    translate.use('en');
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
  });

  function render() {
    const fixture = TestBed.createComponent(OpmlConfigComponent);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const chooseFile = (file: File) => {
      const input = root.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { value: [file], configurable: true });
      input.dispatchEvent(new Event('change'));
    };
    return { root, settle, chooseFile };
  }

  const file = new File(['<opml/>'], 'feeds.opml');

  it('downloads the export as a file and tells how many sources were left out', async () => {
    const { root, settle } = render();
    const createUrl = vi.fn().mockReturnValue('blob:opml');
    URL.createObjectURL = createUrl;
    URL.revokeObjectURL = vi.fn();
    const downloaded: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloaded.push(`${this.href} ${this.download}`);
    });

    root.querySelector<HTMLButtonElement>('[data-testid="opml-export"] button')!.click();
    const req = http.expectOne('/api/feeds/opml');
    expect(req.request.method).toBe('GET');
    const blob = new Blob(['<opml/>']);
    req.flush(blob, { headers: { 'X-Feeds-Omitted': '2' } });
    await settle();

    expect(createUrl).toHaveBeenCalledWith(blob);
    expect(downloaded).toEqual(['blob:opml feeder-subscriptions.opml']);
    expect(root.textContent).toContain('OPML only supports RSS feeds: 2.');
  });

  it('opens the file picker from the import button', () => {
    const { root } = render();
    const picker = vi
      .spyOn(root.querySelector<HTMLInputElement>('input[type="file"]')!, 'click')
      .mockImplementation(() => {});

    root.querySelector<HTMLButtonElement>('[data-testid="opml-import"] button')!.click();

    expect(picker).toHaveBeenCalled();
  });

  it('ignores the import button while an import is running', () => {
    const { root, chooseFile } = render();
    const picker = vi
      .spyOn(root.querySelector<HTMLInputElement>('input[type="file"]')!, 'click')
      .mockImplementation(() => {});

    chooseFile(file);
    // The disabled button lets the pointer through, so the click hits its host.
    root.querySelector<HTMLElement>('[data-testid="opml-import"]')!.click();

    expect(picker).not.toHaveBeenCalled();
    http.expectOne('/api/feeds/opml');
  });

  it('uploads the chosen file and lists the rejected feeds', async () => {
    const { root, settle, chooseFile } = render();

    chooseFile(file);
    const req = http.expectOne('/api/feeds/opml');
    expect(req.request.method).toBe('POST');
    expect((req.request.body as FormData).get('file')).toBeInstanceOf(File);
    req.flush({
      imported: 3,
      alreadySubscribed: 1,
      remaining: 0,
      rejected: [{ url: 'http://127.0.0.1/', reason: 'not a public address' }],
    });
    await settle();

    expect(root.textContent).toContain('Imported: 3. Already subscribed: 1. Rejected: 1.');
    expect(root.textContent).toContain('http://127.0.0.1/');
    expect(root.textContent).toContain('not a public address');
    expect(root.textContent).not.toContain('Import the same file again');
  });

  it('asks for the same file again when part of it is left', async () => {
    const { root, settle, chooseFile } = render();

    chooseFile(file);
    http
      .expectOne('/api/feeds/opml')
      .flush({ imported: 500, alreadySubscribed: 0, remaining: 12, rejected: [] });
    await settle();

    expect(root.textContent).toContain('Feeds left: 12. Import the same file again to continue.');
  });

  it('explains a 413 even when the proxy answers it with an HTML page', async () => {
    const { root, settle, chooseFile } = render();

    chooseFile(file);
    http
      .expectOne('/api/feeds/opml')
      .flush('<html>413 Request Entity Too Large</html>', {
        status: 413,
        statusText: 'Request Entity Too Large',
      });
    await settle();

    expect(root.textContent).toContain('The file is too large. The maximum is 512 kB.');
    expect(root.textContent).not.toContain('<html>');
  });

  it('shows why the server refused the file on a 400', async () => {
    const { root, settle, chooseFile } = render();

    chooseFile(file);
    http
      .expectOne('/api/feeds/opml')
      .flush(
        { message: 'The file is not an OPML document' },
        { status: 400, statusText: 'Bad Request' },
      );
    await settle();

    expect(root.textContent).toContain('This file could not be imported.');
    expect(root.textContent).toContain('The file is not an OPML document');
  });
});
