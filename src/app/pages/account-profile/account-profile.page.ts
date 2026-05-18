import { ChangeDetectorRef, Component, OnInit } from '@angular/core';
import { Location } from '@angular/common';
import { Router } from '@angular/router';
import { LoadingController, PopoverController, ViewWillEnter } from '@ionic/angular';
import { FirebaseService } from '../../services/firebase.service';
import { MediaService } from '../../services/media.service';
import { AppToastService } from '../../services/app-toast.service';
import { AccountProfileMenuPopoverComponent } from './account-profile-menu-popover.component';
import { ConfirmService } from '../../services/confirm.service';
import { PatientDashboardMenuPopoverComponent } from '../patients-dashboard/patient-dashboard-menu-popover.component';
import {
  PROFILE_IMAGE_MAX_BYTES,
  profileImageDisplayUrl,
  validateProfileImageDataUrl,
} from '../../utils/profile-image-validation.util';
import { runAfterOverlayDismiss } from '../../utils/native-media-acquire.util';

type AccountRole = 'patient' | 'caregiver' | 'standard' | 'family_member' | undefined;

interface AccountProfileData {
  email: string;
  createdAt: string;
  name?: string;
  photo?: string;
  role?: AccountRole;
  caregiverInfo?: {
    name: string;
    contactEmail?: string;
    contactPhone?: string;
  };
}

@Component({
  selector: 'app-account-profile',
  templateUrl: './account-profile.page.html',
  styleUrls: ['./account-profile.page.scss'],
  standalone: false
})
export class AccountProfilePage implements OnInit, ViewWillEnter {
  displayName = '';
  email = '';
  photoUrl = '';
  role: AccountRole = undefined;
  phone = '';
  accountCreated: Date | null = null;

  isEditing = false;
  editFirstName = '';
  editLastName = '';
  editEmail = '';
  editPhone = '';
  editPhotoUrl = '';
  isSaving = false;
  showEditPhotoMenu = false;

  pendingAccountPhotoPrepared: string | null = null;
  isAccountPhotoPreviewOpen = false;
  accountPhotoBusy = false;
  private photoCacheBust = 0;

  constructor(
    private location: Location,
    private router: Router,
    private firebaseService: FirebaseService,
    private mediaService: MediaService,
    private popoverCtrl: PopoverController,
    private loadingCtrl: LoadingController,
    private appToast: AppToastService,
    private confirmService: ConfirmService,
    private cdr: ChangeDetectorRef
  ) {}

  /** Avatar URL with cache-buster after upload. */
  get displayPhotoUrl(): string {
    const raw = (this.isEditing ? this.editPhotoUrl || this.photoUrl : this.photoUrl) || '';
    return profileImageDisplayUrl(raw.trim(), this.photoCacheBust);
  }

  ngOnInit(): void {
    void this.loadProfile();
  }

  /** Reload when opening / returning so saved Firestore data always shows. */
  async ionViewWillEnter(): Promise<void> {
    await this.loadProfile();
  }

  get subtitle(): string {
    return this.role === 'family_member' ? 'Here as family' : 'Here to care';
  }

  /** Same card titles as the Caregiver Information block on Profile. */
  get caregiverCardHeading(): string {
    return this.role === 'family_member' ? 'Trusted Family' : 'Caregiver Information';
  }

  get caregiverCardSubheading(): string {
    return 'Your details';
  }

  goBack(): void {
    this.location.back();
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

  async openMenu(ev: Event): Promise<void> {
    const popover = await this.popoverCtrl.create({
      component: AccountProfileMenuPopoverComponent,
      event: ev,
      translucent: true,
      cssClass: 'app-popover-sheet',
      componentProps: {
        onEdit: () => this.startInlineEdit()
      }
    });
    await popover.present();
  }

  startInlineEdit(): void {
    this.isEditing = true;
    const split = this.splitPersonName(this.displayName);
    this.editFirstName = split.firstName;
    this.editLastName = split.lastName;
    this.editEmail = this.email;
    this.editPhone = this.phone;
    this.editPhotoUrl = this.photoUrl;
    this.showEditPhotoMenu = false;
  }

  cancelInlineEdit(): void {
    if (this.isSaving) return;
    this.isEditing = false;
    this.showEditPhotoMenu = false;
  }

  toggleEditPhotoMenu(ev: Event): void {
    try { ev.stopPropagation(); } catch {}
    if (!this.isEditing) return;
    this.showEditPhotoMenu = !this.showEditPhotoMenu;
  }

  onAccountHeaderPhotoTap(ev: Event): void {
    ev.stopPropagation();
    if (this.isSaving || this.accountPhotoBusy || this.isAccountPhotoPreviewOpen) return;
    void this.presentAccountPhotoPopover(ev);
  }

  private async presentAccountPhotoPopover(ev: Event): Promise<void> {
    if (this.isSaving || this.accountPhotoBusy || this.isAccountPhotoPreviewOpen) return;

    const pop = await this.popoverCtrl.create({
      component: PatientDashboardMenuPopoverComponent,
      componentProps: {
        variant: 'photoSimple',
        hasPhoto: !!(this.photoUrl || '').trim() || !!(this.editPhotoUrl || '').trim()
      },
      event: ev,
      showBackdrop: true,
      translucent: true,
      dismissOnSelect: true,
      arrow: true,
      cssClass: 'patient-dashboard-menu-popover'
    });
    await pop.present();
    const { data } = await pop.onDidDismiss<string>();
    if (data === 'camera') {
      runAfterOverlayDismiss(() => void this.prepareAccountPhotoFromSource('camera'));
    } else if (data === 'gallery') {
      runAfterOverlayDismiss(() => void this.prepareAccountPhotoFromSource('gallery'));
    } else if (data === 'removePhoto') {
      void this.removeProfilePhoto();
    }
  }

  cancelAccountPhotoPreview(): void {
    this.pendingAccountPhotoPrepared = null;
    this.isAccountPhotoPreviewOpen = false;
  }

  async confirmAccountPhotoPreview(): Promise<void> {
    const prepared = this.pendingAccountPhotoPrepared;
    if (!prepared) return;
    this.pendingAccountPhotoPrepared = null;
    this.isAccountPhotoPreviewOpen = false;

    if (this.isEditing) {
      this.editPhotoUrl = prepared;
      this.photoUrl = prepared;
      this.cdr.detectChanges();
      return;
    }

    await this.persistAccountPhotoFromDataUrl(prepared);
  }

  private async persistAccountPhotoFromDataUrl(prepared: string): Promise<void> {
    if (this.accountPhotoBusy) return;
    this.accountPhotoBusy = true;
    const previousPhoto = (this.photoUrl || '').trim();
    const localPreview = prepared;
    this.photoUrl = localPreview;
    this.editPhotoUrl = localPreview;
    this.photoCacheBust = Date.now();
    this.cdr.detectChanges();

    const loading = await this.loadingCtrl.create({ message: 'Saving photo…', backdropDismiss: false });
    await loading.present();
    try {
      await this.firebaseService.waitForAuthInit(12000);
      const url = await this.firebaseService.updateAccountProfilePhoto(localPreview);
      this.photoUrl = url;
      this.editPhotoUrl = url;
      this.photoCacheBust = Date.now();
      this.cdr.detectChanges();
      await this.syncSavedProfileToLocalCache();
      await this.confirmService.notify('Profile photo updated.', 'Saved');
    } catch (e: unknown) {
      this.photoUrl = previousPhoto;
      this.editPhotoUrl = previousPhoto;
      this.photoCacheBust = Date.now();
      this.cdr.detectChanges();
      const msg = this.userFacingProfilePhotoError(e instanceof Error ? e.message : 'Could not save photo.');
      await this.confirmService.notify(msg, "Couldn't save");
    } finally {
      await loading.dismiss();
      this.accountPhotoBusy = false;
    }
  }

  private async prepareAccountPhotoFromSource(source: 'camera' | 'gallery'): Promise<void> {
    if (this.isSaving || this.accountPhotoBusy || this.isAccountPhotoPreviewOpen) return;

    let dataUrl: string | null = null;
    try {
      if (source === 'camera') {
        dataUrl = await this.mediaService.takePhoto();
      } else {
        dataUrl = await this.mediaService.chooseFromGallery();
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      if (/cancel/i.test(msg) || /dismiss/i.test(msg)) return;
      if (msg === 'No image selected') return;
      await this.appToast.show(msg || 'Could not get photo.', { color: 'danger' });
      return;
    }

    if (!dataUrl) return;

    const imageCheck = validateProfileImageDataUrl(dataUrl);
    if (!imageCheck.ok) {
      await this.appToast.show(imageCheck.message, { color: 'danger' });
      return;
    }

    this.pendingAccountPhotoPrepared = dataUrl;
    this.isAccountPhotoPreviewOpen = true;
  }

  closeEditPhotoMenu(): void {
    this.showEditPhotoMenu = false;
  }

  async pickPhotoFromCamera(): Promise<void> {
    this.closeEditPhotoMenu();
    runAfterOverlayDismiss(() => void this.prepareAccountPhotoFromSource('camera'));
  }

  async pickPhotoFromGallery(): Promise<void> {
    this.closeEditPhotoMenu();
    runAfterOverlayDismiss(() => void this.prepareAccountPhotoFromSource('gallery'));
  }

  /** Profile photo is optional — remove stored photo and use the default icon. */
  async removeProfilePhoto(): Promise<void> {
    this.closeEditPhotoMenu();
    const hasStored = !!(this.photoUrl || '').trim() || !!(this.editPhotoUrl || '').trim();
    if (!hasStored || this.isAccountPhotoPreviewOpen) return;

    const ok = await this.confirmService.confirm({
      title: 'Remove profile photo?',
      message: 'You can add a photo again anytime. Saving other profile fields does not require a photo.',
      confirmText: 'Remove',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      await this.firebaseService.clearAccountProfilePhoto();
      this.photoUrl = '';
      this.editPhotoUrl = '';
      await this.loadProfile();
      await this.syncSavedProfileToLocalCache();
      await this.appToast.show('Profile photo removed.', { color: 'success' });
    } catch (e: any) {
      await this.appToast.show(e?.message || 'Could not remove photo.', { color: 'danger' });
    }
  }

  async saveEdits(): Promise<void> {
    const firstName = (this.editFirstName || '').trim();
    const lastName = (this.editLastName || '').trim();
    const name = [firstName, lastName].filter(Boolean).join(' ').trim();
    if (!name) {
      await this.appToast.show('Please enter your name.', { color: 'danger' });
      return;
    }

    const ok = await this.confirmService.confirm({
      title: 'Save changes?',
      message: 'Save updates to your profile?',
      confirmText: 'Save',
      cancelText: 'Cancel'
    });
    if (!ok) return;

    this.isSaving = true;
    const loading = await this.loadingCtrl.create({ message: 'Saving...' });
    await loading.present();

    try {
      const email = (this.editEmail || '').trim();
      const phone = (this.editPhone || '').trim();
      const rawPhoto = (this.editPhotoUrl || '').trim();
      let photoOut: string | undefined;
      if (rawPhoto.startsWith('data:image/')) {
        photoOut = await this.firebaseService.updateAccountProfilePhoto(rawPhoto);
      } else if (rawPhoto) {
        photoOut = rawPhoto;
      }

      await this.firebaseService.updateUserProfile({
        name,
        ...(photoOut !== undefined ? { photo: photoOut } : {}),
        email: email || null,
        caregiverInfo: {
          name,
          contactEmail: email,
          contactPhone: phone,
        },
      });

      await this.appToast.show('Profile updated successfully!', { color: 'success' });
      this.isEditing = false;
      this.showEditPhotoMenu = false;
      await this.loadProfile();
      await this.syncSavedProfileToLocalCache();
    } catch (e: any) {
      await this.appToast.show(e?.message || 'Failed to save profile.', { color: 'danger' });
    } finally {
      this.isSaving = false;
      await loading.dismiss();
    }
  }

  private async loadProfile(): Promise<void> {
    try {
      const profile = (await this.firebaseService.getUserProfile()) as AccountProfileData | null;
      const auth = this.firebaseService.getCurrentUser();

      if (!profile) {
        this.email = auth?.email || '';
        this.phone = auth?.phoneNumber || '';
        return;
      }

      this.email =
        (profile.caregiverInfo?.contactEmail || '').trim() ||
        (profile.email || '').trim() ||
        (auth?.email || '').trim() ||
        '';
      this.role = profile.role;
      this.photoUrl = profile.photo || '';

      this.displayName =
        (profile.caregiverInfo?.name || '').trim() ||
        (profile.name || '').trim() ||
        this.email ||
        '';
      const rootPhone = ((profile as { phoneNumber?: string }).phoneNumber || '').toString().trim();
      this.phone =
        (profile.caregiverInfo?.contactPhone || '').trim() ||
        rootPhone ||
        (auth?.phoneNumber || '').trim() ||
        '';
      this.accountCreated = this.parseProfileDate(profile.createdAt);
    } catch (e) {
      console.warn('AccountProfile loadProfile:', e);
    }
  }

  private parseProfileDate(raw: unknown): Date | null {
    if (raw == null || raw === '') return null;
    if (raw instanceof Date) return isNaN(raw.getTime()) ? null : raw;
    if (typeof raw === 'string') {
      const d = new Date(raw);
      return isNaN(d.getTime()) ? null : d;
    }
    const maybe = raw as { toDate?: () => Date };
    if (typeof maybe.toDate === 'function') {
      try {
        const d = maybe.toDate();
        return d instanceof Date && !isNaN(d.getTime()) ? d : null;
      } catch {
        return null;
      }
    }
    return null;
  }

  /** Keep cached `userData` + broadcast in sync with Firestore (Home, dashboard header, etc.). */
  private async syncSavedProfileToLocalCache(): Promise<void> {
    try {
      const p = await this.firebaseService.getUserProfile();
      if (!p) return;
      const raw = localStorage.getItem('userData');
      const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      const prevCg = (prev['caregiverInfo'] as Record<string, unknown> | undefined) || {};
      const cg = (p as { caregiverInfo?: Record<string, unknown> }).caregiverInfo || {};
      const photoVal = (p as { photo?: string }).photo;
      const rootPhone = (p as { phoneNumber?: string }).phoneNumber;
      const merged: Record<string, unknown> = {
        ...prev,
        name: (p as { name?: string }).name ?? prev['name'],
        email: (p as { email?: string }).email ?? prev['email'],
        caregiverInfo: { ...prevCg, ...cg },
        ...(rootPhone !== undefined && rootPhone !== null
          ? { phoneNumber: rootPhone }
          : {})
      };
      if (photoVal && String(photoVal).trim()) merged['photo'] = photoVal;
      else delete merged['photo'];

      localStorage.setItem('userData', JSON.stringify(merged));
      window.dispatchEvent(new CustomEvent('user-profile-updated'));
    } catch {
      /* ignore */
    }
  }

  private splitPersonName(full: string): { firstName: string; lastName: string } {
    const raw = (full || '').trim();
    if (!raw) return { firstName: '', lastName: '' };
    if (raw.includes(',')) {
      const [last, first] = raw.split(',').map((s) => s.trim());
      return { firstName: first || '', lastName: last || '' };
    }
    const parts = raw.split(/\s+/).filter(Boolean);
    if (parts.length === 1) return { firstName: parts[0], lastName: '' };
    return { firstName: parts[0], lastName: parts.slice(1).join(' ') };
  }

  private userFacingProfilePhotoError(raw: string): string {
    const lower = raw.toLowerCase();
    if (lower.includes('not authenticated')) {
      return 'You need to be signed in to save. Please sign in and try again.';
    }
    if (lower.includes('permission') || lower.includes('insufficient')) {
      return 'Could not save (permission denied). Check your connection or try again in a moment.';
    }
    if (lower.includes('too large') || lower.includes('invalid') || lower.includes('prepare')) {
      return 'This image is too large. Try a smaller JPG or PNG under 5 MB.';
    }
    if (lower.includes('network') || lower.includes('offline') || lower.includes('timed out')) {
      return 'Network error while saving. Check your connection and try again.';
    }
    return raw.length > 220 ? `${raw.slice(0, 217)}…` : raw;
  }

  private dataUrlByteLength(dataUrl: string): number {
    const comma = dataUrl.indexOf(',');
    if (comma < 0) return new Blob([dataUrl]).size;
    const b64 = dataUrl.slice(comma + 1);
    const pad = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
    return Math.floor((b64.length * 3) / 4) - pad;
  }

  private async compressPhotoForProfile(dataUrl: string): Promise<string> {
    if (!dataUrl) return dataUrl;
    if (this.dataUrlByteLength(dataUrl) <= PROFILE_IMAGE_MAX_BYTES) return dataUrl;

    const reencode = async (quality: number, maxW: number): Promise<string> => {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Invalid image'));
        el.src = dataUrl;
      });

      const scale = Math.min(1, maxW / Math.max(img.width || 1, img.height || 1));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas not supported');
      ctx.drawImage(img, 0, 0, w, h);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let best = dataUrl;
    let quality = 0.86;
    let maxW = 900;

    for (let i = 0; i < 8; i++) {
      const next = await reencode(quality, maxW);
      best = next;
      if (this.dataUrlByteLength(next) <= PROFILE_IMAGE_MAX_BYTES) return next;
      quality = Math.max(0.5, quality - 0.08);
      maxW = Math.max(520, Math.round(maxW * 0.88));
    }

    return best;
  }
}

