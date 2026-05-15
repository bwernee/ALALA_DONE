import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { ConfirmService } from './confirm.service';
import { PatientModeToastService } from './patient-mode-toast.service';
import { isPatientModeRouteAllowed } from '../utils/patient-mode-routes.util';

const STORAGE_KEY = 'patientMode';

/** Central Patient Mode lock/unlock — confirmations only, no password. */
@Injectable({ providedIn: 'root' })
export class PatientModeService {
  constructor(
    private confirmService: ConfirmService,
    private patientModeToast: PatientModeToastService,
    private router: Router
  ) {}

  isPatientModeEnabled(): boolean {
    try {
      return localStorage.getItem(STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  }

  /** Subscribe via window `patientMode-changed` (detail: boolean). */
  setPatientMode(enabled: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      /* noop */
    }
    window.dispatchEvent(new CustomEvent('patientMode-changed', { detail: enabled }));
  }

  /**
   * Tap when Patient Mode is OFF → confirm, then enable.
   * Returns true if mode was enabled.
   */
  async requestEnable(): Promise<boolean> {
    if (this.isPatientModeEnabled()) return false;

    const ok = await this.confirmService.confirm({
      title: 'Enable Patient Mode?',
      message: 'This will restrict caregiver controls.',
      confirmText: 'Yes',
      cancelText: 'Cancel',
    });
    if (!ok) return false;

    this.setPatientMode(true);
    await this.patientModeToast.showPatientModeOn('Patient Mode Enabled');
    this.ensurePatientSafeRoute();
    return true;
  }

  /**
   * After long-press when ON → confirm, then disable.
   * Returns true if mode was disabled.
   */
  async requestDisable(): Promise<boolean> {
    if (!this.isPatientModeEnabled()) return false;

    const ok = await this.confirmService.confirm({
      title: 'Disable Patient Mode?',
      message: 'Caregiver controls will be enabled.',
      confirmText: 'Yes',
      cancelText: 'Cancel',
    });
    if (!ok) return false;

    this.setPatientMode(false);
    await this.patientModeToast.showPatientModeDisabled();
    return true;
  }

  /** Footer tap: enable when off; hint when on (unlock requires long-press). */
  async onNavTap(): Promise<void> {
    if (!this.isPatientModeEnabled()) {
      await this.requestEnable();
      return;
    }
    await this.patientModeToast.showLongPressHint();
  }

  /** Footer long-press (3.5s) when Patient Mode is on. */
  async onNavLongPress(): Promise<void> {
    if (!this.isPatientModeEnabled()) return;
    await this.requestDisable();
  }

  /** Redirect to Home if the current route is caregiver-only. */
  ensurePatientSafeRoute(): void {
    if (!this.isPatientModeEnabled()) return;
    const url = this.router.url || '/home';
    if (!isPatientModeRouteAllowed(url)) {
      void this.router.navigateByUrl('/home', { replaceUrl: true });
    }
  }
}
