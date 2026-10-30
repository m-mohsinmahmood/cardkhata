import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { IonContent } from '@ionic/angular/standalone';

import { SyncService } from '../services/sync.service';
import { IconComponent } from '../ui/icon.component';
import { TabBarComponent } from '../ui/tab-bar.component';

/** Review inbox (mockup 04). Gap alerts and unreadable messages arrive in phase 3. */
@Component({
  selector: 'app-review',
  standalone: true,
  imports: [IonContent, IconComponent, TabBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ion-content [fullscreen]="true">
      <div class="pt-safe" [style.padding-bottom]="'calc(104px + env(safe-area-inset-bottom))'">
        <header class="flex flex-col gap-1 px-4 pb-2 pt-6">
          <h1 class="text-xl font-bold tracking-[-0.02em]">Review</h1>
          <p class="text-sm font-medium text-muted">Nothing needs a look right now.</p>
        </header>
        <div class="surface-card mx-4 mt-4 flex items-center gap-3 p-4">
          <div class="flex h-10 w-10 flex-none items-center justify-center rounded-full bg-added-bg text-added">
            <app-icon name="check" [stroke]="2.5" />
          </div>
          <div class="flex flex-col gap-1">
            <span class="text-sm font-bold">All clear</span>
            <span class="text-xs font-medium text-muted">Every BOP message so far was read.</span>
          </div>
        </div>
      </div>
      <div slot="fixed" class="bottom-0 left-0 right-0 w-full" style="position: fixed">
        <app-tab-bar active="review" />
      </div>
    </ion-content>
  `,
})
export class ReviewPage {
  readonly sync = inject(SyncService);
}
