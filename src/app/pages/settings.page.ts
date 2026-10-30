import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AlertController, IonContent } from '@ionic/angular/standalone';

import { AppStore, SETTING } from '../services/app-store.service';
import { IconComponent } from '../ui/icon.component';
import { TabBarComponent } from '../ui/tab-bar.component';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [IonContent, IconComponent, TabBarComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: 'settings.page.html',
})
export class SettingsPage {
  readonly store = inject(AppStore);
  private readonly alerts = inject(AlertController);

  async editStatementDay(): Promise<void> {
    const alert = await this.alerts.create({
      header: 'Statement day',
      message: 'Day of the month the bill closes. A cycle runs from the next day to this day.',
      inputs: [{ name: 'day', type: 'number', min: 1, max: 31, value: this.store.statementDay() }],
      buttons: [
        { text: 'Cancel', role: 'cancel' },
        {
          text: 'Save',
          handler: (data: { day: string }) => {
            const day = Number(data.day);
            if (!Number.isInteger(day) || day < 1 || day > 31) {
              return false;
            }
            void this.store.repo.setSetting(SETTING.statementDay, String(day)).then(() => this.store.refresh());
            return true;
          },
        },
      ],
    });
    await alert.present();
  }
}
