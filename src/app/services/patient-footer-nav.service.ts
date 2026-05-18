import { Injectable } from '@angular/core';
import { Router } from '@angular/router';
import { ConfirmService } from './confirm.service';
import { FirebaseService, PATIENT_OWNER_CAREGIVER_LS_KEY } from './firebase.service';

/**
 * Bottom-nav “Patients” entry: optionally confirm leaving the current patient scope
 * before opening My Patients.
 */
@Injectable({ providedIn: 'root' })
export class PatientFooterNavService {
  constructor(
    private router: Router,
    private confirmService: ConfirmService,
    private firebaseService: FirebaseService
  ) {}

  async goToPatientsDashboardFromFooter(): Promise<void> {
    const selected = (localStorage.getItem('selectedPatientId') || '').trim();
    const uid = (localStorage.getItem('userId') || '').trim();
    if (!selected) {
      await this.router.navigate(['/patients-dashboard']);
      return;
    }
    if (uid && selected === uid) {
      await this.router.navigate(['/patients-dashboard']);
      return;
    }

    let displayName = this.patientDisplayNameFromCache();
    if (!displayName) {
      try {
        displayName = (await this.firebaseService.getSelectedPatientDisplayName()).trim();
      } catch {
        displayName = '';
      }
    }
    if (!displayName || /^there$/i.test(displayName)) {
      displayName = 'this patient';
    }

    const ok = await this.confirmService.confirm({
      title: 'Leave patient session?',
      message: `This will log you out from ${displayName}'s account and return to My Patients.`,
      confirmText: 'Go to Patients',
      cancelText: 'Cancel',
      tone: 'default'
    });
    if (!ok) return;

    localStorage.removeItem('selectedPatientId');
    localStorage.removeItem(PATIENT_OWNER_CAREGIVER_LS_KEY);
    localStorage.removeItem('patientDetails');
    try {
      window.dispatchEvent(new CustomEvent('user-profile-updated'));
    } catch {
      /* ignore */
    }
    await this.router.navigate(['/patients-dashboard']);
  }

  private patientDisplayNameFromCache(): string {
    try {
      const raw = localStorage.getItem('patientDetails');
      if (!raw) return '';
      const p = JSON.parse(raw) as { name?: string; nickname?: string };
      const nick = (p?.nickname || '').trim();
      const name = (p?.name || '').trim();
      return nick || name;
    } catch {
      return '';
    }
  }
}
