import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';
import { LucideDownload, LucideRss, LucideUpload } from '@lucide/angular';
import { TranslatePipe } from '@ngx-translate/core';
import { FeedsService, OpmlImportResult } from '../core/services/feeds.service';
import { ButtonComponent } from '../ui/atoms/button.component';
import { AlertComponent } from '../ui/molecules/alert.component';
import { SettingRowComponent } from '../ui/molecules/setting-row.component';

@Component({
  selector: 'app-opml-config',
  standalone: true,
  imports: [
    TranslatePipe,
    ButtonComponent,
    AlertComponent,
    SettingRowComponent,
    LucideRss,
    LucideDownload,
    LucideUpload,
  ],
  template: `
    <section class="bg-bg-surface rounded-2xl shadow-elevation-1 border border-border-default p-6 sm:p-8">
      <h2 class="text-heading-h2 font-medium text-text-primary mb-6 flex items-center gap-2.5">
        <svg lucideRss class="w-5 h-5 text-icon-secondary"></svg>
        <span>{{ 'SETTINGS.OPML_TITLE' | translate }}</span>
      </h2>

      <div class="divide-y divide-border-subtle">
        <app-setting-row
          [title]="'SETTINGS.OPML_EXPORT' | translate"
          [description]="'SETTINGS.OPML_EXPORT_DESC' | translate"
        >
          <app-button
            data-testid="opml-export"
            variant="secondary"
            size="md"
            [disabled]="exporting()"
            (click)="exporting() || exportFeeds()"
          >
            <svg lucideDownload class="w-4 h-4"></svg>
            <span>{{ 'SETTINGS.OPML_EXPORT_BTN' | translate }}</span>
          </app-button>
        </app-setting-row>

        <app-setting-row
          [title]="'SETTINGS.OPML_IMPORT' | translate"
          [description]="'SETTINGS.OPML_IMPORT_DESC' | translate"
        >
          <input
            #fileInput
            type="file"
            accept=".opml,.xml"
            class="hidden"
            (change)="importFeeds(fileInput)"
          />
          <app-button
            data-testid="opml-import"
            variant="secondary"
            size="md"
            [disabled]="importing()"
            (click)="importing() || fileInput.click()"
          >
            <svg lucideUpload class="w-4 h-4"></svg>
            <span>{{
              (importing() ? 'SETTINGS.OPML_IMPORTING' : 'SETTINGS.OPML_IMPORT_BTN') | translate
            }}</span>
          </app-button>
        </app-setting-row>
      </div>

      <div class="flex flex-col gap-4 mt-4 empty:hidden">
        @if (omitted() > 0) {
          <app-alert
            tone="info"
            [description]="'SETTINGS.OPML_OMITTED' | translate: { count: omitted() }"
          ></app-alert>
        }
        @if (errorKey(); as key) {
          <app-alert
            tone="danger"
            [title]="key | translate"
            [description]="errorDetail()"
          ></app-alert>
        }
        @if (result(); as res) {
          <app-alert
            [tone]="res.rejected.length > 0 || res.remaining > 0 ? 'warning' : 'success'"
            [title]="
              'SETTINGS.OPML_IMPORT_DONE'
                | translate
                  : {
                      imported: res.imported,
                      alreadySubscribed: res.alreadySubscribed,
                      rejected: res.rejected.length,
                    }
            "
          >
            @if (res.remaining > 0) {
              <p class="mt-2">
                {{ 'SETTINGS.OPML_REMAINING' | translate: { count: res.remaining } }}
              </p>
            }
            @if (res.rejected.length > 0) {
              <p class="mt-2">{{ 'SETTINGS.OPML_REJECTED' | translate }}:</p>
              <ul class="mt-1 max-h-60 overflow-y-auto flex flex-col gap-1.5" tabindex="0">
                @for (item of res.rejected; track item.url) {
                  <li class="break-all">
                    <span class="font-mono text-xs">{{ item.url }}</span>
                    <span class="block text-xs opacity-90">{{ item.reason }}</span>
                  </li>
                }
              </ul>
            }
          </app-alert>
        }
      </div>
    </section>
  `,
})
export class OpmlConfigComponent {
  private feedsService = inject(FeedsService);

  exporting = signal(false);
  importing = signal(false);
  omitted = signal(0);
  result = signal<OpmlImportResult | null>(null);
  errorKey = signal('');
  errorDetail = signal('');

  async exportFeeds() {
    this.clearMessages();
    this.exporting.set(true);
    try {
      const { file, omitted } = await this.feedsService.exportOpml();
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = 'feeder-subscriptions.opml';
      link.click();
      URL.revokeObjectURL(url);
      this.omitted.set(omitted);
    } catch {
      this.errorKey.set('SETTINGS.OPML_EXPORT_ERROR');
    } finally {
      this.exporting.set(false);
    }
  }

  async importFeeds(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;

    this.clearMessages();
    this.importing.set(true);
    try {
      this.result.set(await this.feedsService.importOpml(file));
    } catch (err) {
      const { status, error } = err as HttpErrorResponse;
      if (status === 413) {
        this.errorKey.set('SETTINGS.OPML_TOO_LARGE');
      } else if (status === 400) {
        this.errorKey.set('SETTINGS.OPML_INVALID');
        this.errorDetail.set(error?.message ?? '');
      } else {
        this.errorKey.set('SETTINGS.OPML_IMPORT_ERROR');
      }
    } finally {
      this.importing.set(false);
      // Choosing the same file again only fires "change" after a reset.
      input.value = '';
    }
  }

  private clearMessages() {
    this.omitted.set(0);
    this.result.set(null);
    this.errorKey.set('');
    this.errorDetail.set('');
  }
}
