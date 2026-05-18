import { ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild, ElementRef } from '@angular/core';
import { Router } from '@angular/router';
import { ActionSheetController, AlertController, LoadingController, ModalController, ViewWillEnter } from '@ionic/angular';
import { withDeletingSpinner } from '../../utils/delete-loading.util';
import { PasswordEntryModalComponent } from '../../shared/password-entry-modal/password-entry-modal.component';
import {
  FirebaseService,
  PATIENT_OWNER_CAREGIVER_LS_KEY,
  PatientAccessGrantSummary,
  TrustedPatientInvite
} from '../../services/firebase.service';
import { ConfirmService } from '../../services/confirm.service';
import { PatientModeService } from '../../services/patient-mode.service';
import { PatientFooterNavService } from '../../services/patient-footer-nav.service';
import { validateProfileImageDataUrl, validateProfileImageFile } from '../../utils/profile-image-validation.util';

@Component({
  selector: 'app-settings',
  templateUrl: './settings.page.html',
  styleUrls: ['./settings.page.scss'],
  standalone: false
})
export class SettingsPage implements OnInit, OnDestroy, ViewWillEnter {
  private patientModeChangedListener?: (e: Event) => void;
  userData: any = {};
  isPatientMode: boolean = false;

  
  securityCode = '';
  private USED_CODES_KEY = 'alala_used_security_codes_v1';
  private readonly CODE_LEN = 24;
  
  
  private readonly ALPHABET = '23456789BCDFGHJKLMNPQRSTVWXZ';

  isEditingName = false;
  isEditingEmail = false;
  nameDraft = '';
  emailDraft = '';
  savingName = false;
  savingEmail = false;

  
  @ViewChild('cameraInput') cameraInput!: ElementRef<HTMLInputElement>;
  @ViewChild('galleryInput') galleryInput!: ElementRef<HTMLInputElement>;

  
  canManageTrustedFamily = false;
  /**
   * Controls the patient row under Settings: owner may delete the patient account;
   * grantee/trusted access may only remove their own access (not delete the patient).
   */
  settingsPatientExitAction: 'none' | 'deleteOwner' | 'removeGrantee' = 'none';
  patientsForTrustedFamily: Array<{
    id: string;
    name?: string;
    nickname?: string;
    photo?: string;
  }> = [];
  trustedFamilyPatientId = '';
  trustedFamilyContact = '';
  trustedFamilyLoading = false;
  trustedFamilySectionLoading = false;
  pendingInvitesSent: TrustedPatientInvite[] = [];
  activeGrants: PatientAccessGrantSummary[] = [];
  private inviteeNameCache: Record<string, string> = {};

  expandedSections: { [key: string]: boolean } = {
    contacts: false
  };

  constructor(
    private router: Router,
    private alertCtrl: AlertController,
    private modalCtrl: ModalController,
    private actionSheetCtrl: ActionSheetController,
    private firebaseService: FirebaseService,
    private confirmService: ConfirmService,
    private loadingCtrl: LoadingController,
    public patientMode: PatientModeService,
    private cdr: ChangeDetectorRef,
    public patientFooterNav: PatientFooterNavService
  ) {}

  async ngOnInit() {
    await this.loadUserDataFromFirebase();
    await this.initTrustedFamilyPanel();
    this.syncPatientMode();
    this.refreshSettingsPatientExitAction();

    this.patientModeChangedListener = (e: Event) => {
      this.isPatientMode = !!(e as CustomEvent<boolean>).detail;
      this.cdr.markForCheck();
    };
    window.addEventListener('patientMode-changed', this.patientModeChangedListener as EventListener);
  }

  ngOnDestroy(): void {
    if (this.patientModeChangedListener) {
      window.removeEventListener('patientMode-changed', this.patientModeChangedListener as EventListener);
    }
  }

  /** Refresh patient exit action when returning; trusted-family data loads when the section is opened. */
  async ionViewWillEnter() {
    this.syncPatientMode();
    this.applyTrustedFamilyPatientFromAppSelection();
    if (this.expandedSections['contacts'] && this.canManageTrustedFamily) {
      await this.refreshTrustedFamilyPatientContext();
    }
    this.refreshSettingsPatientExitAction();
    this.cdr.markForCheck();
  }

  async loadUserDataFromFirebase() {
    try {
      const user = this.firebaseService.getCurrentUser();
      if (user) {
        const data = await this.firebaseService.getUserData(user.uid);
        this.userData = data || {};
        
        
        if (this.userData?.securityCode) {
          this.securityCode = String(this.userData.securityCode);
        } else {
          
          this.securityCode = user.uid;
          this.userData.securityCode = user.uid;
        }
        return;
      }
    } catch {}
    
    this.loadUserData();
    if (this.userData?.securityCode) {
      this.securityCode = String(this.userData.securityCode);
    } else {
      this.ensureSecurityCode();
    }
  }

  

  loadUserData() {
    const stored = localStorage.getItem('userData');
    this.userData = stored ? JSON.parse(stored) : {};
  }

  private async ensureSecurityCode() {
    const validRe = new RegExp(`^[${this.ALPHABET}]{${this.CODE_LEN}}$`);
    const existing = this.userData?.securityCode;

    if (typeof existing === 'string' && validRe.test(existing)) {
      this.securityCode = existing;
      this._addToUsedCodes(existing);
      return;
    }

    
    let code = '';
    const used = this._getUsedCodes();
    do {
      code = this.secureRandomFromAlphabet(this.CODE_LEN, this.ALPHABET);
    } while (used.includes(code));

    this.securityCode = code;
    this.userData = { ...(this.userData || {}), securityCode: code };
    
    
    try {
      const currentUser = this.firebaseService.getCurrentUser();
      if (currentUser) {
        await this.firebaseService.updateUserData(currentUser.uid, { securityCode: code });
      }
    } catch (error) {
      console.error('Failed to save security code to Firebase:', error);
    }
    
    localStorage.setItem('userData', JSON.stringify(this.userData));
    this._addToUsedCodes(code);
    window.dispatchEvent(new CustomEvent('user-profile-updated'));
  }

  private secureRandomFromAlphabet(len: number, alphabet: string): string {
    
    const out: string[] = [];
    const n = alphabet.length;
    const maxUnbiased = Math.floor(256 / n) * n; 

    const buf = new Uint8Array(len * 2); 
    while (out.length < len) {
      crypto.getRandomValues(buf);
      for (let i = 0; i < buf.length && out.length < len; i++) {
        const v = buf[i];
        if (v < maxUnbiased) {
          out.push(alphabet[v % n]);
        }
      }
    }
    return out.join('');
  }

  private _getUsedCodes(): string[] {
    try {
      const raw = localStorage.getItem(this.USED_CODES_KEY);
      return raw ? (JSON.parse(raw) as string[]) : [];
    } catch {
      return [];
    }
  }
  private _addToUsedCodes(code: string) {
    const list = this._getUsedCodes();
    if (!list.includes(code)) {
      list.push(code);
      localStorage.setItem(this.USED_CODES_KEY, JSON.stringify(list));
    }
  }

  async openPhotoSheet() {
    const sheet = await this.actionSheetCtrl.create({
      header: 'Update Profile Picture',
      buttons: [
        { text: 'Take Photo', icon: 'camera', handler: () => this.cameraInput?.nativeElement.click() },
        { text: 'Choose from Gallery', icon: 'image', handler: () => this.galleryInput?.nativeElement.click() },
        { text: 'Cancel', role: 'cancel', icon: 'close' }
      ]
    });
    await sheet.present();
  }

  async onPhotoPicked(ev: Event, _source: 'camera' | 'gallery') {
    const input = ev.target as HTMLInputElement;
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;

    const fileCheck = validateProfileImageFile(file);
    if (!fileCheck.ok) {
      await this.toast(fileCheck.message, 'warning');
      return;
    }

    try {
      const dataUrl = await this.readFileAsDataURL(file);
      const dataCheck = validateProfileImageDataUrl(dataUrl);
      if (!dataCheck.ok) {
        await this.toast(dataCheck.message, 'warning');
        return;
      }
      this.userData = { ...(this.userData || {}), photo: dataUrl };
      localStorage.setItem('userData', JSON.stringify(this.userData));
      window.dispatchEvent(new CustomEvent('user-profile-updated'));
      await this.toast('Profile photo updated', 'success');
    } catch {
      await this.toast('Could not load image', 'danger');
    }
  }

  private readFileAsDataURL(file: File): Promise<string> {
    return new Promise((res, rej) => {
      const r = new FileReader();
      r.onerror = () => rej(new Error('read error'));
      r.onload = () => res(String(r.result));
      r.readAsDataURL(file);
    });
  }

  

  beginNameEdit() {
    if (this.isEditingName) return;
    this.nameDraft = (this.userData.name || '').trim();
    this.isEditingName = true;
  }

  async saveName() {
    if (!this.isEditingName || this.savingName) return;
    this.savingName = true;

    const name = (this.nameDraft || '').trim();
    this.userData = { ...(this.userData || {}), name };
    localStorage.setItem('userData', JSON.stringify(this.userData));
    window.dispatchEvent(new CustomEvent('user-profile-updated'));
    this.isEditingName = false;
    this.savingName = false;
    await this.toast('Name updated', 'success');
  }

  cancelNameEdit() {
    this.isEditingName = false;
    this.savingName = false;
    this.nameDraft = '';
  }

  

  beginEmailEdit() {
    if (this.isEditingEmail) return;
    this.emailDraft = (this.userData.email || '').trim();
    this.isEditingEmail = true;
  }

  async saveEmail() {
    if (!this.isEditingEmail || this.savingEmail) return;
    const email = (this.emailDraft || '').trim();

    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      await this.toast('Please enter a valid email', 'warning');
      return;
    }

    this.savingEmail = true;
    this.userData = { ...(this.userData || {}), email };
    localStorage.setItem('userData', JSON.stringify(this.userData));
    window.dispatchEvent(new CustomEvent('user-profile-updated'));
    this.isEditingEmail = false;
    this.savingEmail = false;
    await this.toast('Email updated', 'success');
  }

  cancelEmailEdit() {
    this.isEditingEmail = false;
    this.savingEmail = false;
    this.emailDraft = '';
  }

  /** First segment before comma, else first word (e.g. "yo, yo" → "yo"). */
  displayFirstName(label: string): string {
    const t = (label || '').trim();
    if (!t) return '';
    const comma = t.indexOf(',');
    if (comma >= 0) return t.slice(0, comma).trim();
    const parts = t.split(/\s+/).filter(Boolean);
    return parts[0] || t;
  }

  grantDisplayFirstName(g: PatientAccessGrantSummary): string {
    const name = (g.displayName || '').trim();
    if (name) return this.displayFirstName(name);
    return (g.familyMemberId || '').trim();
  }

  goToPatientsDashboard() {
    this.router.navigate(['/patients-dashboard']);
  }

  async confirmGoToPatientsForSwitch() {
    const ok = await this.confirmService.confirm({
      title: 'Go to Patients?',
      message:
        'You’ll open the Patients tab to choose who you’re sending invites for. Come back to Settings afterward.',
      confirmText: 'Go to Patients',
      cancelText: 'Cancel',
      tone: 'default'
    });
    if (ok) this.goToPatientsDashboard();
  }

  async logout() {
    const ok = await this.confirmService.confirm({
      title: 'Log out?',
      message: 'You will need to sign in again to use the app.',
      confirmText: 'Log out',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    const ok2 = await this.confirmService.confirm({
      title: 'Are you sure?',
      message: 'This will sign you out of the app.',
      confirmText: 'Log out',
      cancelText: 'Back',
      tone: 'danger'
    });
    if (!ok2) return;

    try {
      await this.firebaseService.logout();
    } catch (e) {
      console.warn('Logout error (continuing redirect):', e);
    }

    try {
      localStorage.removeItem('userLoggedIn');
      localStorage.removeItem('userEmail');
      localStorage.removeItem('userId');
      localStorage.removeItem('userData');
      localStorage.removeItem('selectedPatientId');
    } catch {}

    this.router.navigate(['/']);
  }

  async clearAllData() {
    const ok = await this.confirmService.confirm({
      title: 'Clear all local data?',
      message: 'This removes cached cards, sessions, and patient details on this device.',
      confirmText: 'Clear',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    this.clearAllLocalDataKeys();
    await this.confirmService.notify('All local data was cleared.', 'Done');
  }

  private clearAllLocalDataKeys() {
    const keysToRemove: string[] = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;

        // Built-in category caches (old + new scoped)
        if (k === 'peopleCards' || k === 'placesCards' || k === 'objectsCards') keysToRemove.push(k);
        if (k.startsWith('peopleCards_') || k.startsWith('placesCards_') || k.startsWith('objectsCards_')) keysToRemove.push(k);

        // Sessions/stats caches
        if (k === 'gameSessions' || k.startsWith('gameSessions_') || k.startsWith('gameSessions:')) keysToRemove.push(k);

        // Patient caches / selection
        if (k === 'patientDetails' || k === 'selectedPatientId') keysToRemove.push(k);
        if (k === PATIENT_OWNER_CAREGIVER_LS_KEY) keysToRemove.push(k);
        if (k.startsWith('photoMemoriesCache_') || k.startsWith('videoMemoriesCache_')) keysToRemove.push(k);

        // Custom categories/cards caches
        if (k === 'alala_custom_categories_v1' || k.startsWith('alala_custom_categories_v1_')) keysToRemove.push(k);
        if (k.startsWith('alala_cards_') || k.startsWith('Cards_')) keysToRemove.push(k);

        // Anything else that is explicitly app-owned
        if (k.startsWith('patient_') || k.startsWith('alala_')) keysToRemove.push(k);
      }
    } catch {
      // ignore
    }

    try {
      Array.from(new Set(keysToRemove)).forEach((k) => localStorage.removeItem(k));
    } catch {
      // ignore
    }
  }

  private async toast(message: string, _color?: 'success' | 'warning' | 'danger' | 'primary' | 'medium') {
    // Toasts removed for defense UI consistency (use consistent modals instead).
    await this.confirmService.notify(message);
  }

  private refreshSettingsPatientExitAction(): void {
    const uid =
      this.firebaseService.getCurrentUser()?.uid?.trim() ||
      localStorage.getItem('userId')?.trim() ||
      '';
    let selected = '';
    let ownerLs = '';
    try {
      selected = (localStorage.getItem('selectedPatientId') || '').trim();
      ownerLs = (localStorage.getItem(PATIENT_OWNER_CAREGIVER_LS_KEY) || '').trim();
    } catch {
      selected = '';
      ownerLs = '';
    }
    if (!uid || !selected) {
      this.settingsPatientExitAction = 'none';
      return;
    }
    const effectiveOwner = (ownerLs || uid).trim();
    if (effectiveOwner !== uid) {
      this.settingsPatientExitAction = 'removeGrantee';
      return;
    }
    this.settingsPatientExitAction = this.canManageTrustedFamily ? 'deleteOwner' : 'none';
  }


  private async initTrustedFamilyPanel() {
    try {
      this.canManageTrustedFamily = await this.firebaseService.isPrimaryCaregiverAccount();
    } catch {
      this.canManageTrustedFamily = false;
    }
    this.refreshSettingsPatientExitAction();
    if (!this.canManageTrustedFamily) return;
    try {
      this.patientsForTrustedFamily = await this.firebaseService.getPatients();
    } catch (e) {
      console.warn('Settings: load patients for invites', e);
      this.patientsForTrustedFamily = [];
    }
    this.applyTrustedFamilyPatientFromAppSelection();
    await this.reloadTrustedFamilyLists();
  }

  /** Re-read selected patient from localStorage (single-patient accounts still auto-pick). */
  private async refreshTrustedFamilyPatientContext() {
    if (!this.canManageTrustedFamily) return;
    this.trustedFamilySectionLoading = true;
    this.cdr.markForCheck();
    try {
      this.patientsForTrustedFamily = await this.firebaseService.getPatients();
      this.applyTrustedFamilyPatientFromAppSelection();
      await this.reloadTrustedFamilyLists();
    } catch {
      /* keep previous list */
    } finally {
      this.trustedFamilySectionLoading = false;
      this.cdr.markForCheck();
    }
  }

  /**
   * Uses the same patient as the rest of the app (Patients tab selection).
   * If you only have one patient, that one is used automatically.
   */
  private applyTrustedFamilyPatientFromAppSelection() {
    const list = this.patientsForTrustedFamily;
    if (list.length === 0) {
      this.trustedFamilyPatientId = '';
      return;
    }
    if (list.length === 1) {
      this.trustedFamilyPatientId = list[0].id;
      return;
    }
    let sel = '';
    try {
      sel = (localStorage.getItem('selectedPatientId') || '').trim();
    } catch {
      sel = '';
    }
    this.trustedFamilyPatientId = sel && list.some((p) => p.id === sel) ? sel : '';
  }

  get trustedFamilyPatientLabel(): string {
    const p = this.patientsForTrustedFamily.find((x) => x.id === this.trustedFamilyPatientId);
    if (!p) return '';
    const t = (p.nickname || p.name || '').trim();
    return t || p.id;
  }

  get trustedFamilyPatientPhotoUrl(): string {
    const p = this.patientsForTrustedFamily.find((x) => x.id === this.trustedFamilyPatientId);
    return (p?.photo ?? '').trim();
  }

  private async reloadTrustedFamilyLists() {
    const pid = (this.trustedFamilyPatientId || '').trim();
    if (!pid || !this.canManageTrustedFamily) {
      this.pendingInvitesSent = [];
      this.activeGrants = [];
      return;
    }
    try {
      const [inv, gr] = await Promise.all([
        this.firebaseService.listTrustedInvitesSentForPatient(pid),
        this.firebaseService.listActivePatientAccessGrantsForPatient(pid)
      ]);
      this.pendingInvitesSent = inv;
      this.activeGrants = gr;
      await this.hydrateInviteeDisplayNames();
    } catch (e) {
      console.error('Settings: trusted family lists', e);
      this.pendingInvitesSent = [];
      this.activeGrants = [];
    }
  }

  private async hydrateInviteeDisplayNames() {
    const ids = new Set<string>();
    for (const i of this.pendingInvitesSent) {
      if (i.inviteeUserId) ids.add(i.inviteeUserId);
    }
    for (const id of ids) {
      if (this.inviteeNameCache[id]) continue;
      try {
        const p = await this.firebaseService.getUserProfile(id);
        const label = String(p?.name || p?.firstName || p?.email || '').trim();
        this.inviteeNameCache[id] = label && label !== id ? label : '';
      } catch {
        this.inviteeNameCache[id] = '';
      }
    }
  }

  inviteeDisplayName(uid: string) {
    const cached = (this.inviteeNameCache[uid] || '').trim();
    if (cached && cached !== uid) return cached;
    return 'Invited user';
  }

  async cancelPendingTrustedInviteSent(inv: TrustedPatientInvite): Promise<void> {
    if (!this.canManageTrustedFamily || !inv?.id) return;
    const ok = await this.confirmService.confirm({
      title: 'Cancel invitation?',
      message:
        'The trusted family member will no longer see this invite. You can send a new invitation afterward.',
      confirmText: 'Cancel invite',
      cancelText: 'Back',
      tone: 'danger'
    });
    if (!ok) return;
    try {
      await this.firebaseService.cancelPendingTrustedPatientInviteAsCaregiver(inv.id);
      await this.reloadTrustedFamilyLists();
      await this.confirmService.notify('Pending invitation removed.', 'Cancelled');
    } catch (e: any) {
      await this.confirmService.notify(e?.message || 'Could not cancel invite.', 'Error');
    }
  }

  async sendTrustedFamilyInvite() {
    const pid = (this.trustedFamilyPatientId || '').trim();
    const contact = (this.trustedFamilyContact || '').trim();
    if (!this.canManageTrustedFamily) return;
    if (!pid) {
      await this.confirmService.notify(
        'Choose a patient on the Patients tab first, then come back here.',
        'Pick a patient'
      );
      return;
    }
    if (!contact) {
      await this.confirmService.notify('Enter an email or contact number.', 'Contact required', {
        afterDismiss: () => {
          this.trustedFamilyContact = '';
        }
      });
      return;
    }
    this.trustedFamilyLoading = true;
    this.cdr.markForCheck();
    let successMessage: string | null = null;
    let errorMessage: string | null = null;
    try {
      await this.firebaseService.sendTrustedPatientAccessInvite(pid, contact);
      await this.reloadTrustedFamilyLists();
      successMessage =
        'Invitation sent. They can accept it from their Patients screen.';
    } catch (e: any) {
      errorMessage = e?.message || 'Could not send invite.';
    } finally {
      this.trustedFamilyLoading = false;
      this.cdr.detectChanges();
    }
    if (errorMessage) {
      await this.confirmService.notify(errorMessage, 'Error', {
        afterDismiss: () => {
          this.trustedFamilyContact = '';
        }
      });
    } else if (successMessage) {
      await this.confirmService.notify(successMessage, 'Sent', {
        afterDismiss: () => {
          this.trustedFamilyContact = '';
        }
      });
    }
  }

  onPatientModeNavTap(): void {
    void this.patientMode.onNavTap().then(() => this.syncPatientMode());
  }

  onPatientModeNavLongPress(): void {
    void this.patientMode.onNavLongPress().then(() => this.syncPatientMode());
  }

  private syncPatientMode(): void {
    this.isPatientMode = this.patientMode.isPatientModeEnabled();
    this.cdr.markForCheck();
  }

  private checkPatientMode() {
    this.syncPatientMode();
  }

  goBack() {
    this.router.navigate(['/home']);
  }

  
  async toggleSection(section: string) {
    const willExpand = !this.expandedSections[section];
    this.expandedSections[section] = willExpand;
    if (section !== 'contacts' || !willExpand) {
      this.cdr.markForCheck();
      return;
    }
    if (!this.canManageTrustedFamily) {
      try {
        this.canManageTrustedFamily = await this.firebaseService.isPrimaryCaregiverAccount();
      } catch {
        this.canManageTrustedFamily = false;
      }
    }
    if (this.canManageTrustedFamily) {
      if (this.patientsForTrustedFamily.length === 0) {
        await this.initTrustedFamilyPanel();
      } else {
        await this.refreshTrustedFamilyPatientContext();
      }
    }
    this.cdr.markForCheck();
  }

  
  async changePassword() {
    const user = this.firebaseService.getCurrentUser();
    if (!user?.email) {
      await this.confirmService.notify(
        'Password change is only available for accounts that signed in with email and password.',
        'Not available'
      );
      return;
    }

    const modal = await this.modalCtrl.create({
      component: PasswordEntryModalComponent,
      cssClass: 'app-confirm-modal',
      componentProps: {
        title: 'Change login password',
        message: 'Updates your Firebase sign-in password.',
        primaryButtonText: 'Update',
        fields: [
          { key: 'cur', label: 'Current password', placeholder: 'Current password', autocomplete: 'current-password' },
          {
            key: 'nw',
            label: 'New password',
            placeholder: 'New password (min. 6 characters)',
            autocomplete: 'new-password',
          },
          { key: 'cf', label: 'Confirm new password', placeholder: 'Confirm new password', autocomplete: 'new-password' },
        ],
      },
    });
    await modal.present();
    const { data } = await modal.onDidDismiss<{ confirmed?: boolean; values?: Record<string, string> }>();
    if (!data?.confirmed || !data.values) return;
    await this.submitAccountPasswordChangeFromValues(data.values);
  }

  private async submitAccountPasswordChangeFromValues(values: Record<string, string>) {
    const current = String(values['cur'] ?? '').trim();
    const next = String(values['nw'] ?? '').trim();
    const confirm = String(values['cf'] ?? '').trim();
    if (!current || !next || !confirm) {
      await this.confirmService.notify('Fill in all fields.', 'Missing info');
      return;
    }
    if (next.length < 6) {
      await this.confirmService.notify('New password must be at least 6 characters.', 'Too short');
      return;
    }
    if (next !== confirm) {
      await this.confirmService.notify('New passwords do not match.', 'Mismatch');
      return;
    }
    try {
      await this.firebaseService.changeSignedInUserPassword(current, next);
      await this.confirmService.notify('Your login password was updated.', 'Success');
    } catch (e: any) {
      const code = String(e?.code || '');
      if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
        await this.confirmService.notify('Current password is incorrect.', 'Could not update');
      } else if (code === 'auth/weak-password') {
        await this.confirmService.notify('Choose a stronger password.', 'Weak password');
      } else {
        await this.confirmService.notify(e?.message || 'Could not update password.', 'Error');
      }
    }
  }

  async deletePatient() {
    this.refreshSettingsPatientExitAction();
    const selectedPatientId = (localStorage.getItem('selectedPatientId') || '').trim();
    if (!selectedPatientId) {
      await this.confirmService.notify('Select a patient first, then try again.', 'No patient selected');
      return;
    }
    if (this.settingsPatientExitAction !== 'deleteOwner') {
      await this.confirmService.notify(
        'Only the caregiver who created this patient can delete their account.',
        'Not allowed'
      );
      return;
    }

    const ok = await this.confirmService.confirm({
      title: 'Delete patient account?',
      message:
        'This permanently deletes the patient record, including their progress, memories, and settings.',
      confirmText: 'Delete patient',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await withDeletingSpinner(this.loadingCtrl, async () => {
        await this.firebaseService.deletePatient(selectedPatientId);
      });
      await this.confirmService.notify('Patient was deleted.', 'Deleted');
      this.router.navigate(['/patients-dashboard']);
    } catch (error) {
      console.error('Error deleting patient:', error);
      const msg =
        (error as any)?.message ||
        'Could not delete this patient. Please try again.';
      await this.confirmService.notify(msg, 'Couldn’t delete');
    }
  }

  async removeGrantedPatientAccess() {
    this.refreshSettingsPatientExitAction();
    const patientId = (localStorage.getItem('selectedPatientId') || '').trim();
    if (!patientId) {
      await this.confirmService.notify('Select a patient first, then try again.', 'No patient selected');
      return;
    }
    if (this.settingsPatientExitAction !== 'removeGrantee') {
      await this.confirmService.notify('You don’t have shared access to remove.', 'Not applicable');
      return;
    }

    let ownerCaregiver = '';
    try {
      ownerCaregiver = (localStorage.getItem(PATIENT_OWNER_CAREGIVER_LS_KEY) || '').trim();
    } catch {
      ownerCaregiver = '';
    }
    if (!ownerCaregiver) {
      await this.confirmService.notify('Could not determine the caregiver for this patient.', 'Error');
      return;
    }

    const ok = await this.confirmService.confirm({
      title: 'Remove access?',
      message:
        'You will lose access to this patient until their caregiver grants access again. The patient record is not deleted.',
      confirmText: 'Remove access',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await withDeletingSpinner(this.loadingCtrl, async () => {
        await this.firebaseService.revokeMyPatientAccessGrant(ownerCaregiver, patientId);
        const selected = (localStorage.getItem('selectedPatientId') || '').trim();
        if (selected === patientId) {
          localStorage.removeItem('selectedPatientId');
          localStorage.removeItem(PATIENT_OWNER_CAREGIVER_LS_KEY);
          localStorage.removeItem('patientDetails');
          try {
            window.dispatchEvent(new CustomEvent('user-profile-updated'));
          } catch {
            /* ignore */
          }
        }
      });
      await this.confirmService.notify('Your access was removed.', 'Done');
      this.router.navigate(['/patients-dashboard']);
    } catch (e: any) {
      await this.confirmService.notify(e?.message || 'Could not remove access.', 'Error');
    }
    this.refreshSettingsPatientExitAction();
    this.cdr.markForCheck();
  }

}
