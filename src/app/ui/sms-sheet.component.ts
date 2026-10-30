import { ChangeDetectionStrategy, Component, inject, Input } from '@angular/core';
import { IonContent, ModalController } from '@ionic/angular/standalone';

import type { RawSms } from '../core/models';
import { IconComponent } from './icon.component';

/** Bottom sheet with the original bank SMS (Transaction detail → Original SMS). */
@Component({
  selector: 'app-sms-sheet',
  standalone: true,
  imports: [IonContent, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content>
      <div class="flex flex-col gap-4 p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-md font-bold">Original SMS</h2>
          <button aria-label="Close" class="flex h-11 w-11 items-center justify-center rounded-full" (click)="close()">
            <app-icon name="close" />
          </button>
        </div>
        @if (raw) {
          <p
            class="whitespace-pre-wrap rounded-2xl bg-inset p-4 font-mono text-xs font-medium leading-5"
            [textContent]="raw.body"
          ></p>
          <span class="text-xs font-medium text-muted">
            From {{ raw.sender || 'unknown sender' }} · received {{ received(raw) }} ·
            {{ raw.source === 'live' ? 'caught live' : 'found by inbox scan' }}
          </span>
        } @else {
          <p class="text-sm font-medium text-muted">
            {{
              manual
                ? 'This charge was added by hand, so there is no bank SMS.'
                : 'The SMS for this charge is not stored.'
            }}
          </p>
        }
      </div>
    </ion-content>
  `,
})
export class SmsSheetComponent {
  @Input() raw: RawSms | null = null;
  @Input() manual = false;
  private readonly modals = inject(ModalController);

  received(raw: RawSms): string {
    return new Date(raw.receivedAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' });
  }

  close(): void {
    void this.modals.dismiss();
  }
}
