import { Injectable } from '@angular/core';
import { ToastController } from '@ionic/angular';

/**
 * Top toasts for Patient Mode / Standard Mode (replaces full-screen “Done” modals).
 */
@Injectable({ providedIn: 'root' })
export class PatientModeToastService {
  constructor(private toastCtrl: ToastController) {}

  async showPatientModeOn(message = 'Patient Mode Enabled'): Promise<void> {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2600,
      position: 'top',
      cssClass: 'app-toast-patient-mode-on',
    });
    await toast.present();
  }

  async showPatientModeDisabled(message = 'Patient Mode Disabled'): Promise<void> {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2600,
      position: 'top',
      cssClass: 'app-toast-standard-mode-on',
    });
    await toast.present();
  }

  /** Shown when user taps Caregiver while Patient Mode is locked. */
  async showLongPressHint(
    message = 'Press and hold Caregiver for 3 seconds to unlock.'
  ): Promise<void> {
    const toast = await this.toastCtrl.create({
      message,
      duration: 2800,
      position: 'top',
      cssClass: 'app-toast-patient-mode-hint',
    });
    await toast.present();
  }

  /** @deprecated Use showPatientModeDisabled */
  async showStandardModeOn(message = 'Patient Mode Disabled'): Promise<void> {
    return this.showPatientModeDisabled(message);
  }
}
