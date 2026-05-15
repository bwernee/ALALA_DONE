import { Component, Input, OnInit } from '@angular/core';
import { ModalController } from '@ionic/angular';
import { FirebaseService } from '../../services/firebase.service';
import { resolveAuthEmailOrPhone } from '../../utils/auth-email.utils';

export interface PasswordEntryFieldDef {
  key: string;
  label: string;
  placeholder?: string;
  maxlength?: number;
  autocomplete?: string;
}

@Component({
  selector: 'app-password-entry-modal',
  templateUrl: './password-entry-modal.component.html',
  styleUrls: ['./password-entry-modal.component.scss'],
  standalone: false
})
export class PasswordEntryModalComponent implements OnInit {
  @Input() title = '';
  @Input() message = '';
  @Input() fields: PasswordEntryFieldDef[] = [];
  @Input() primaryButtonText = 'OK';
  /** When true, shows “Forgot password?” (same as login) for Exit Patient Mode — sends Firebase reset email for the signed-in account. */
  @Input() showForgotPinLink = false;

  values: Record<string, string> = {};
  visibility: Record<string, boolean> = {};

  private forgotBusy = false;

  constructor(
    private modalCtrl: ModalController,
    private firebaseService: FirebaseService
  ) {}

  ngOnInit(): void {
    for (const f of this.fields || []) {
      this.values[f.key] = '';
      this.visibility[f.key] = false;
    }
  }

  toggle(key: string): void {
    this.visibility[key] = !this.visibility[key];
  }

  dismissCancel(): void {
    void this.modalCtrl.dismiss(null, 'cancel');
  }

  submit(): void {
    void this.modalCtrl.dismiss({ confirmed: true, values: { ...this.values } }, 'confirm');
  }

  /** Same behavior as login `onForgotPassword`: Firebase password-reset email for this account. */
  async onForgotPatientModePassword(): Promise<void> {
    if (!this.showForgotPinLink || this.forgotBusy) return;
    this.forgotBusy = true;
    try {
      const user = this.firebaseService.getCurrentUser();
      if (!user?.uid) {
        alert('Sign in again to recover your password.');
        return;
      }
      let raw = (user.email || '').trim();
      if (!raw && user.phoneNumber) {
        raw = user.phoneNumber;
      }
      const email = resolveAuthEmailOrPhone(raw);
      if (!email) {
        alert('No email or contact number is available for this account. Add one in Settings, then try again.');
        return;
      }
      try {
        await this.firebaseService.sendPasswordReset(email);
        alert('Password reset email sent. Check your inbox.');
      } catch (e: any) {
        alert(e?.message || 'Could not send reset email.');
      }
    } finally {
      this.forgotBusy = false;
    }
  }
}
