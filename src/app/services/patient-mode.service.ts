import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { LoadingController, ModalController } from '@ionic/angular';
import { ConfirmModalComponent } from '../shared/confirm-modal/confirm-modal.component';
import { isPatientModeRouteAllowed } from '../utils/patient-mode-routes.util';

const STORAGE_KEY = 'patientMode';

/** Central Patient Mode lock/unlock — modals only (no toasts). */
@Injectable({ providedIn: 'root' })
export class PatientModeService {
  constructor(
    private modalCtrl: ModalController,
    private loadingCtrl: LoadingController,
    private router: Router
  ) {}

  isPatientModeEnabled(): boolean {
    try {
      const raw = (localStorage.getItem(STORAGE_KEY) || '').trim();
      if (!raw) return false;
      if (raw === 'true') return true;
      if (raw === 'false') return false;
      try {
        return !!JSON.parse(raw);
      } catch {
        return false;
      }
    } catch {
      return false;
    }
  }

  setPatientMode(enabled: boolean): void {
    try {
      localStorage.setItem(STORAGE_KEY, enabled ? 'true' : 'false');
    } catch {
      /* noop */
    }
    window.dispatchEvent(new CustomEvent('patientMode-changed', { detail: enabled }));
  }

  private async dismissBlockingOverlays(): Promise<void> {
    try {
      const top = await this.loadingCtrl.getTop();
      if (top) await top.dismiss();
    } catch {
      /* noop */
    }
  }

  private async presentConfirmModal(opts: {
    title: string;
    message: string;
    confirmText: string;
    cancelText?: string;
    tone?: 'default' | 'danger';
    showDismiss?: boolean;
  }): Promise<boolean> {
    await this.dismissBlockingOverlays();
    const modal = await this.modalCtrl.create({
      component: ConfirmModalComponent,
      cssClass: 'app-confirm-modal',
      backdropDismiss: false,
      componentProps: {
        title: opts.title,
        message: opts.message,
        confirmText: opts.confirmText,
        cancelText: opts.cancelText ?? 'Cancel',
        tone: opts.tone ?? 'default',
        showDismiss: opts.showDismiss !== false,
      },
    });
    await modal.present();
    const res = await modal.onWillDismiss<boolean>();
    return res.role !== 'backdrop' && !!res.data;
  }

  private async presentNoticeModal(title: string, message: string): Promise<void> {
    await this.dismissBlockingOverlays();
    const modal = await this.modalCtrl.create({
      component: ConfirmModalComponent,
      cssClass: 'app-confirm-modal confirm-modal--success',
      backdropDismiss: false,
      componentProps: {
        title,
        message,
        confirmText: 'OK',
        showDismiss: false,
        tone: 'default',
      },
    });
    await modal.present();
    await modal.onDidDismiss();
  }

  async requestEnable(): Promise<boolean> {
    if (this.isPatientModeEnabled()) return false;

    const ok = await this.presentConfirmModal({
      title: 'Enable Patient Mode?',
      message:
        'This will restrict caregiver controls. The patient will not see add, edit, or delete buttons.',
      confirmText: 'Yes, enable',
      cancelText: 'Cancel',
    });
    if (!ok) return false;

    this.setPatientMode(true);
    await this.presentNoticeModal('Patient Mode Enabled', 'Caregiver controls are now hidden for the patient.');
    this.ensurePatientSafeRoute();
    return true;
  }

  async requestDisable(): Promise<boolean> {
    if (!this.isPatientModeEnabled()) return false;

    const ok = await this.presentConfirmModal({
      title: 'Disable Patient Mode?',
      message: 'Caregiver controls will be enabled again.',
      confirmText: 'Yes, disable',
      cancelText: 'Cancel',
    });
    if (!ok) return false;

    this.setPatientMode(false);
    await this.presentNoticeModal('Patient Mode Disabled', 'Caregiver controls are available again.');
    return true;
  }

  /** Footer tap: enable when off; info modal when on (unlock requires long-press). */
  async onNavTap(): Promise<void> {
    if (!this.isPatientModeEnabled()) {
      await this.requestEnable();
      return;
    }
    await this.presentNoticeModal(
      'Patient Mode is on',
      'Press and hold the Caregiver tab for 3 seconds to disable Patient Mode.'
    );
  }

  async onNavLongPress(): Promise<void> {
    if (!this.isPatientModeEnabled()) return;
    await this.requestDisable();
  }

  ensurePatientSafeRoute(): void {
    if (!this.isPatientModeEnabled()) return;
    const url = this.router.url || '/home';
    if (!isPatientModeRouteAllowed(url)) {
      void this.router.navigateByUrl('/home', { replaceUrl: true });
    }
  }
}
