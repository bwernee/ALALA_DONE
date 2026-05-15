import { Component } from '@angular/core';
import { Router, ActivatedRoute } from '@angular/router';
import { LoadingController, ToastController, ViewWillEnter, ViewWillLeave } from '@ionic/angular';
import { FirebaseService } from '../../services/firebase.service';
import { ConfirmService } from '../../services/confirm.service';
import { MemoryRecallPersonalSessionService } from '../../services/memory-recall-personal-session.service';

export type MrPicture = { id: string; label: string; src: string; createdAt: number };

const MAX_UPLOADS = 9;
const MIN_SELECTED_FOR_GAME = 6;

@Component({
  selector: 'app-memory-recall-personal',
  templateUrl: './memory-recall-personal.page.html',
  styleUrls: ['./memory-recall-personal.page.scss'],
  standalone: false,
})
export class MemoryRecallPersonalPage implements ViewWillEnter, ViewWillLeave {
  pictures: MrPicture[] = [];
  /** Photos included in the next game (subset of library). */
  gamePickIds = new Set<string>();
  /** Bulk-delete picker */
  bulkDeleteMode = false;
  bulkDeleteIds = new Set<string>();

  /** While patient mode is loading photos then intro → game (hides add/manage UI). */
  patientLaunchBusy = false;

  private patientPersonalFlowBusy = false;

  /** Patient: avoid flashing the library after we hand off to Memory Recall Challenge. */
  private navigatingToChallenge = false;

  readonly maxUploads = MAX_UPLOADS;
  readonly minForGame = MIN_SELECTED_FOR_GAME;

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private firebaseService: FirebaseService,
    private confirmService: ConfirmService,
    private sessionService: MemoryRecallPersonalSessionService,
    private loadingCtrl: LoadingController,
    private toastCtrl: ToastController
  ) {}

  async ionViewWillEnter(): Promise<void> {
    if (this.isPatientMode) {
      this.patientLaunchBusy = true;
    }

    const savedId = this.route.snapshot.queryParamMap.get('saved');
    await this.loadPictures();
    if (savedId) {
      this.gamePickIds.add(savedId);
      this.gamePickIds = new Set(this.gamePickIds);
      void this.router.navigate(['/memory-recall-personal'], { replaceUrl: true });
    }

    if (this.isPatientMode && !this.patientPersonalFlowBusy) {
      this.patientPersonalFlowBusy = true;
      try {
        await this.runPatientPersonalEntryFlow();
      } finally {
        this.patientPersonalFlowBusy = false;
        if (!(this.isPatientMode && this.navigatingToChallenge)) {
          this.patientLaunchBusy = false;
        }
      }
    } else {
      this.patientLaunchBusy = false;
    }
  }

  ionViewWillLeave(): void {
    this.navigatingToChallenge = false;
    this.patientLaunchBusy = false;
  }

  get selectedGameCount(): number {
    return this.gamePickIds.size;
  }

  get canStartGame(): boolean {
    return this.selectedGameCount >= MIN_SELECTED_FOR_GAME && this.selectedGameCount <= MAX_UPLOADS;
  }

  get atUploadCap(): boolean {
    return this.pictures.length >= MAX_UPLOADS;
  }

  get isPatientMode(): boolean {
    try {
      return localStorage.getItem('patientMode') === 'true';
    } catch {
      return false;
    }
  }

  goBack(): void {
    void this.router.navigate(['/memory-recall']);
  }

  async goToAddPhoto(): Promise<void> {
    if (this.isPatientMode) return;
    if (this.atUploadCap) {
      await this.confirmService.notify(
        'You can save up to 9 photos. Please remove one before adding another.',
        'Photo limit'
      );
      return;
    }
    void this.router.navigate(['/memory-recall-add-photo']);
  }

  private readLocalPictures(): MrPicture[] {
    try {
      const key = this.firebaseService.memoryRecallPicturesLocalStorageKey();
      const raw = localStorage.getItem(key);
      if (!raw) return [];
      const list = JSON.parse(raw) as MrPicture[];
      return Array.isArray(list) ? list.filter(p => p?.id && p?.src) : [];
    } catch {
      return [];
    }
  }

  private removeLocalPicture(id: string): void {
    try {
      const key = this.firebaseService.memoryRecallPicturesLocalStorageKey();
      const next = this.readLocalPictures().filter(p => p.id !== id);
      localStorage.setItem(key, JSON.stringify(next));
    } catch (e) {
      console.warn('removeLocalPicture', e);
    }
  }

  private mergeLists(remote: MrPicture[], local: MrPicture[]): MrPicture[] {
    const byId = new Map<string, MrPicture>();
    for (const p of local) byId.set(p.id, p);
    for (const p of remote) byId.set(p.id, p);
    return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
  }

  async loadPictures(): Promise<void> {
    const local = this.readLocalPictures();
    let remote: MrPicture[] = [];
    try {
      remote = await this.firebaseService.getMemoryRecallPicturesOnce();
    } catch (e) {
      console.warn('loadPictures remote', e);
    }
    this.pictures = this.mergeLists(remote, local);
    this.syncGamePicksAfterLoad();
  }

  /** Default: include every photo in the game set when possible. */
  private syncGamePicksAfterLoad(): void {
    const ids = this.pictures.map(p => p.id);
    const next = new Set<string>();
    for (const id of ids) {
      if (this.gamePickIds.has(id)) next.add(id);
    }
    if (next.size === 0 && ids.length) {
      for (const id of ids) next.add(id);
    }
    this.gamePickIds = next;
  }

  /** Whole card tap: toggle game pick or bulk mark. */
  onPhotoCardTap(pic: MrPicture, _ev: Event): void {
    if (this.isPatientMode) return;
    if (this.bulkDeleteMode) {
      if (this.bulkDeleteIds.has(pic.id)) this.bulkDeleteIds.delete(pic.id);
      else this.bulkDeleteIds.add(pic.id);
      this.bulkDeleteIds = new Set(this.bulkDeleteIds);
    } else {
      if (this.gamePickIds.has(pic.id)) this.gamePickIds.delete(pic.id);
      else this.gamePickIds.add(pic.id);
      this.gamePickIds = new Set(this.gamePickIds);
    }
  }

  onPhotoCardKeydown(pic: MrPicture, ev: Event): void {
    const ke = ev as KeyboardEvent;
    if (ke.key !== 'Enter' && ke.key !== ' ') return;
    ke.preventDefault();
    this.onPhotoCardTap(pic, ev);
  }

  toggleBulkDeleteMode(): void {
    if (this.isPatientMode) return;
    this.bulkDeleteMode = !this.bulkDeleteMode;
    this.bulkDeleteIds = new Set();
  }

  selectAllForBulkDelete(): void {
    this.bulkDeleteIds = new Set(this.pictures.map(p => p.id));
  }

  clearBulkDeleteSelection(): void {
    this.bulkDeleteIds = new Set();
  }

  async deleteBulkSelected(): Promise<void> {
    if (this.isPatientMode) return;
    if (this.bulkDeleteIds.size === 0) {
      void this.toast('Select one or more photos to remove.');
      return;
    }
    const n = this.bulkDeleteIds.size;
    const ok = await this.confirmService.confirm({
      title: n === 1 ? 'Remove this photo?' : 'Remove these photos?',
      message:
        n === 1
          ? 'Are you sure you want to delete this image?'
          : 'Are you sure you want to delete all selected images?',
      confirmText: 'Yes, remove',
      cancelText: 'Cancel',
      tone: 'danger',
    });
    if (!ok) return;
    await this.performDeleteIds([...this.bulkDeleteIds]);
    this.bulkDeleteMode = false;
    this.bulkDeleteIds = new Set();
  }

  private async performDeleteIds(ids: string[]): Promise<void> {
    const loading = await this.loadingCtrl.create({ message: 'Removing…' });
    await loading.present();
    try {
      for (const id of ids) {
        try {
          await this.firebaseService.deleteMemoryRecallPicture(id);
        } catch (e) {
          console.warn('deleteMemoryRecallPicture', id, e);
        }
        this.removeLocalPicture(id);
        this.gamePickIds.delete(id);
      }
      this.gamePickIds = new Set(this.gamePickIds);
      await this.loadPictures();
    } finally {
      await loading.dismiss();
    }
  }

  async startGame(): Promise<void> {
    if (this.isPatientMode) return;
    if (!this.canStartGame) {
      void this.toast(`Please choose at least ${MIN_SELECTED_FOR_GAME} photos for the game.`);
      return;
    }
    const selected = this.getSelectedSourcesForChallenge();
    const ok = await this.promptConfirmStartPersonalRecall();
    if (!ok) return;
    this.commitPersonalChallengeNavigation(selected);
  }

  private getSelectedSourcesForChallenge(): string[] {
    return this.pictures.filter(p => this.gamePickIds.has(p.id)).map(p => p.src).slice(0, MAX_UPLOADS);
  }

  private async promptConfirmStartPersonalRecall(): Promise<boolean> {
    return this.confirmService.confirm({
      title: 'Start the game?',
      message:
        'We use only your saved photos. You will study 3 of them, then pick those same 3 among 6 choices (other saved photos fill in the rest). Ready to begin?',
      confirmText: 'Start game',
      cancelText: 'Not yet',
    });
  }

  private commitPersonalChallengeNavigation(selected: string[]): void {
    this.sessionService.setPersonalGameSources(selected);
    if (this.isPatientMode) {
      this.navigatingToChallenge = true;
    }
    void this.router.navigate(['/memory-recall-challenge'], { queryParams: { mode: 'personal' } });
  }

  /**
   * Patient mode: no add/remove/CRUD — load saved photos, then hand off to Memory Recall Challenge.
   * Instructions + Start happen only on the challenge screen (`presentReadyIntroModal`), same as
   * when a caregiver starts a round after meeting photo requirements.
   */
  private async runPatientPersonalEntryFlow(): Promise<void> {
    if (this.pictures.length === 0) {
      await this.confirmService.notify(
        'No family photos yet. Your caregiver can add them from Memory Recall → Personal Recall when not in Patient Mode.',
        'Personal Recall'
      );
      this.goBack();
      return;
    }

    if (this.pictures.length < MIN_SELECTED_FOR_GAME) {
      await this.confirmService.notify(
        `This game needs at least ${MIN_SELECTED_FOR_GAME} photos. There ${this.pictures.length === 1 ? 'is' : 'are'} only ${this.pictures.length} saved right now. Your caregiver can add more when not in Patient Mode.`,
        'Not enough photos'
      );
      this.goBack();
      return;
    }

    const use = this.pictures.slice(0, MAX_UPLOADS);
    this.gamePickIds = new Set(use.map(p => p.id));
    const selected = use.map(p => p.src);
    this.commitPersonalChallengeNavigation(selected);
  }

  private async toast(message: string): Promise<void> {
    const t = await this.toastCtrl.create({ message, duration: 2600, position: 'bottom' });
    await t.present();
  }
}
