import { Injectable } from '@angular/core';
import { ConfirmService } from './confirm.service';

/** Patient mode feedback — centered modal only (no toasts). */
@Injectable({ providedIn: 'root' })
export class PatientModeToastService {
  constructor(private confirmService: ConfirmService) {}

  async showPatientModeOn(message = 'Patient Mode Enabled'): Promise<void> {
    await this.confirmService.notify(message, 'Patient Mode');
  }

  async showPatientModeDisabled(message = 'Patient Mode Disabled'): Promise<void> {
    await this.confirmService.notify(message, 'Patient Mode');
  }

  async showLongPressHint(message = 'Press and hold Caregiver for 3 seconds to unlock.'): Promise<void> {
    await this.confirmService.notify(message, 'Tip');
  }

  /** @deprecated Use showPatientModeDisabled */
  async showStandardModeOn(message = 'Patient Mode Disabled'): Promise<void> {
    return this.showPatientModeDisabled(message);
  }
}
