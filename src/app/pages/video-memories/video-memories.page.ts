/**
 * VIDEO MEMORIES PAGE
 * 
 * Displays and manages the user's video memories.
 * Videos are uploaded to Cloudinary (cloud storage) and metadata is stored in Firebase.
 * 
 * FLOW:
 * 1. Page loads → subscribe to Firebase for the video list
 * 2. Firebase returns video metadata (URLs, titles, thumbnails)
 * 3. Videos are displayed in a scrollable gallery grid
 * 4. The user can add/edit/delete videos
 * 5. Cloudinary stores the actual video files
 * 
 * STORAGE ARCHITECTURE:
 * - Cloudinary: stores the actual video files and generates thumbnails
 * - Firebase Firestore: stores metadata (id, title, videoUrl, thumbnailUrl, etc.)
 */

import {
  AfterViewInit,
  ChangeDetectorRef,
  Component,
  ElementRef,
  HostListener,
  OnDestroy,
  OnInit,
  QueryList,
  ViewChild,
  ViewChildren,
  NgZone,
} from '@angular/core';
import { AlertController, LoadingController, Platform } from '@ionic/angular';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Capacitor } from '@capacitor/core';
import { FirebaseService } from '../../services/firebase.service';
import { MediaService } from '../../services/media.service';
import { ConfirmService } from '../../services/confirm.service';
import { withDeletingSpinner, withSavingSpinner } from '../../utils/delete-loading.util';
import { Location } from '@angular/common';
import { CloudinaryService } from '../../services/cloudinary.service';

// ═══════════════════════════════════════════════════════════════════════════════
// TYPE DEFINITIONS
// ═══════════════════════════════════════════════════════════════════════════════

/** Video metadata structure */
interface VideoMeta {
  id: string;
  path: string;
  label?: string;
  createdAt: number;
  poster?: string;
  thumbnail?: string;
  thumb?: string;
}

/** Video with a playable source URL */
interface VideoView extends VideoMeta {
  src: string;
}

// ═══════════════════════════════════════════════════════════════════════════════
// COMPONENT
// ═══════════════════════════════════════════════════════════════════════════════

@Component({
  selector: 'app-video-memories',
  templateUrl: './video-memories.page.html',
  styleUrls: ['./video-memories.page.scss'],
  standalone: false,
})
export class VideoMemoriesPage implements OnInit, AfterViewInit, OnDestroy {
  private static readonly MAX_VIDEO_SECONDS = 60;
  /** Recommended limit for 60s @ 720p: 60MB. */
  private static readonly MAX_VIDEO_BYTES = 60 * 1024 * 1024;
  /** 720p cap (accept portrait too): max dimension 1280 and min dimension 720. */
  private static readonly MAX_VIDEO_LONG_EDGE = 1280;
  private static readonly MAX_VIDEO_SHORT_EDGE = 720;
  
  // ─────────────────────────────────────────────────────────────────────────────
  // VIEW CHILDREN (DOM references)
  // ─────────────────────────────────────────────────────────────────────────────
  
  @ViewChild('cameraInput') cameraInput!: ElementRef<HTMLInputElement>;
  @ViewChild('uploadInput') uploadInput!: ElementRef<HTMLInputElement>;
  @ViewChild('reels') reelsEl?: ElementRef<HTMLElement>;
  @ViewChildren('vidRef') vidRefs!: QueryList<ElementRef<HTMLVideoElement>>;
  @ViewChild('detailVideoRef') detailVideoRef!: ElementRef<HTMLVideoElement>;
  @ViewChildren('reelVideo') reelVideoRefs!: QueryList<ElementRef<HTMLVideoElement>>;

  // ─────────────────────────────────────────────────────────────────────────────
  // UI STATE
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Whether patient mode is enabled (hides some controls) */
  isPatientMode = false;

  /** Inline grid playback index in Patient Mode (-1 = none). */
  patientPlayingIndex = -1;

  /** Loading state for initial subscription fetch */
  isLoading = true;

  /** Controls the "Add Video" popup (custom modal like Patients Dashboard). */
  showAddMenuModal = false;

  /** Preview before save (required after pick/record). */
  showVideoPreviewModal = false;
  previewVideoUrl: string | null = null;

  /** Title step after preview confirm (optional title, empty by default). */
  showUploadTitleModal = false;
  uploadTitleValue = '';
  private pendingUploadFile: File | null = null;
  private previewObjectUrl: string | null = null;
  private pendingVideoSource: 'camera' | 'upload' | null = null;
  uploadInProgress = false;
  
  /** Listener for patient mode changes */
  private patientModeListener?: (e: any) => void;

  // ─────────────────────────────────────────────────────────────────────────────
  // VIDEO DATA
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** All videos from Firebase */
  videos: VideoView[] = [];
  
  /** Videos formatted for display (includes loop padding) */
  displayVideos: VideoView[] = [];
  
  /** Progress state per video (current time, duration) */
  progress: Array<{ current: number; duration: number }> = [];

  // ─────────────────────────────────────────────────────────────────────────────
  // EDIT STATE
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Index of the video being edited (null if none) */
  editingIndex: number | null = null;
  
  /** Current edit label value */
  editLabel = '';
  
  /** Expanded title index (used in patient mode) */
  private expandedTitleIndex: number | null = null;

  // ─────────────────────────────────────────────────────────────────────────────
  // SCROLL STATE (for the infinite-loop effect)
  // ─────────────────────────────────────────────────────────────────────────────
  
  private cancelPressed = false;
  private scrollEndTimer: any = null;
  private isJumping = false;
  private currentDisplayIndex = 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // SYNC STATE
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Interval para sa periodic refresh */
  private syncInterval: any = null;
  
  /** Timestamp sa last sync */
  private lastSyncTime = 0;
  
  /** Firebase subscription cleanup function */
  private videosUnsub?: any;

  // ─────────────────────────────────────────────────────────────────────────────
  // DETAIL MODAL STATE
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Whether the detail modal is visible */
  showDetailModal = false;
  
  /** Karon nga gipili nga video para sa detail view */
  selectedVideo: VideoView | null = null;
  
  /** Index sa gipili nga video */
  selectedVideoIndex = -1;

  // Reels viewer state
  showReels = false;
  reelsActiveIndex = 0;
  reelsIsPlaying = true;
  private reelsUserPaused = false;
  private reelsMuted = false;
  showReelsMenu = false;
  reelsActiveCurrent = 0;
  reelsActiveDuration = 0;
  private reelsSnapTimer: any = null;
  private isSnappingReels = false;
  reelsIsRenaming = false;
  reelsRenameValue = '';
  
  /** Whether the detail video is currently playing */
  isDetailVideoPlaying = false;
  
  /** Karon nga playback time sa detail modal */
  detailVideoCurrent = 0;
  
  /** Total duration sa video sa detail modal */
  detailVideoDuration = 0;

  // ─────────────────────────────────────────────────────────────────────────────
  // SELECTION MODE (bulk delete)
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Whether selection mode is active */
  isSelectionMode = false;
  
  /** Set of selected video IDs */
  selectedVideos: Set<string> = new Set();
  showHeaderMenuModal = false;

  /** Row “⋯” menu (list layout): which video id’s menu is open. */
  openRowMenuVideoId: string | null = null;

  // ─────────────────────────────────────────────────────────────────────────────
  // EDIT MODAL STATE
  // ─────────────────────────────────────────────────────────────────────────────
  
  /** Whether the edit modal is visible */
  showEditModal = false;
  
  /** Title being edited */
  editVideoTitle = '';
  
  /** Video being edited */
  videoBeingEdited: VideoView | null = null;

  // ─────────────────────────────────────────────────────────────────────────────
  // PLACEHOLDER IMAGE (for videos without a thumbnail)
  // ─────────────────────────────────────────────────────────────────────────────
  
  readonly placeholderDataUrl: string = 'data:image/svg+xml;utf8,' + encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 9" width="160" height="90">
      <defs>
        <linearGradient id="g" x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" stop-color="#f3ecff"/>
          <stop offset="1" stop-color="#fff7fb"/>
        </linearGradient>
      </defs>
      <rect width="16" height="9" fill="url(#g)" />
      <rect x="0.5" y="0.5" width="15" height="8" rx="1" ry="1" fill="none" stroke="rgba(126,71,152,0.25)"/>
      <circle cx="8" cy="4.5" r="3" fill="rgba(126,71,152,0.10)" />
      <polygon points="7,3.4 7,5.6 9.5,4.5" fill="rgba(126,71,152,0.85)" />
    </svg>
  `);

  constructor(
    private _plt: Platform,
    private cdr: ChangeDetectorRef,
    private zone: NgZone,
    private alertCtrl: AlertController,
    private loadingCtrl: LoadingController,
    private firebaseService: FirebaseService,
    private cloudinaryService: CloudinaryService,
    private mediaService: MediaService,
    private location: Location,
    private confirmService: ConfirmService,
  ) {}

  openHeaderMenu(ev?: Event) {
    try { ev?.stopPropagation(); } catch {}
    this.showHeaderMenuModal = true;
    this.cdr.detectChanges();
  }

  closeHeaderMenu() {
    this.showHeaderMenuModal = false;
    this.cdr.detectChanges();
  }

  @HostListener('document:click', ['$event'])
  onDocumentClick(ev: MouseEvent): void {
    if (!this.openRowMenuVideoId) return;
    const t = ev.target as HTMLElement | null;
    if (t?.closest?.('.video-list__actions')) return;
    this.openRowMenuVideoId = null;
    this.cdr.detectChanges();
  }

  toggleRowVideoMenu(videoId: string, ev: Event): void {
    try {
      ev.stopPropagation();
    } catch {
      /* ignore */
    }
    const id = (videoId || '').trim();
    if (!id) return;
    this.openRowMenuVideoId = this.openRowMenuVideoId === id ? null : id;
    this.cdr.detectChanges();
  }

  closeRowVideoMenu(): void {
    this.openRowMenuVideoId = null;
    this.cdr.detectChanges();
  }

  onVideoListRowActivate(index: number, ev: MouseEvent): void {
    const el = ev.target as HTMLElement | null;
    if (el?.closest?.('.video-list__actions')) return;
    if (el?.closest?.('.video-list__pick')) return;
    if (this.isSelectionMode) {
      const id = this.videos[index]?.id;
      if (id) this.toggleVideoSelection(id);
      return;
    }
    this.openReelsAt(index);
  }

  isPatientVideoPlaying(index: number): boolean {
    return this.isPatientMode && this.patientPlayingIndex === index;
  }

  async togglePatientGridVideo(index: number, ev?: Event): Promise<void> {
    try {
      ev?.stopPropagation();
    } catch {
      /* noop */
    }
    const videoEl = document.querySelector(
      `video.patient-grid-video[data-patient-video-index="${index}"]`
    ) as HTMLVideoElement | null;
    if (!videoEl) return;

    if (this.patientPlayingIndex === index && !videoEl.paused) {
      videoEl.pause();
      this.patientPlayingIndex = -1;
      this.cdr.markForCheck();
      return;
    }

    this.stopAllPatientGridVideos();
    try {
      videoEl.muted = false;
      await videoEl.play();
      this.patientPlayingIndex = index;
    } catch (err) {
      console.warn('Patient grid video play failed:', err);
      this.patientPlayingIndex = -1;
    }
    this.cdr.markForCheck();
  }

  private stopAllPatientGridVideos(): void {
    document.querySelectorAll('video.patient-grid-video').forEach((el) => {
      const v = el as HTMLVideoElement;
      try {
        v.pause();
        v.currentTime = 0;
      } catch {
        /* noop */
      }
    });
    this.patientPlayingIndex = -1;
  }

  videoHasTitle(video: VideoView): boolean {
    return !!(video.label || '').trim();
  }

  onRowVideoEdit(video: VideoView, ev: Event): void {
    try {
      ev.stopPropagation();
    } catch {
      /* ignore */
    }
    this.closeRowVideoMenu();
    if (this.isPatientMode) return;
    this.editVideo(video);
  }

  async onRowVideoDelete(_video: VideoView, index: number, ev: Event): Promise<void> {
    try {
      ev.stopPropagation();
    } catch {
      /* ignore */
    }
    this.closeRowVideoMenu();
    if (this.isPatientMode) return;
    await this.deleteVideoFromGallery(index);
  }

  onHeaderSelectOne() {
    this.closeHeaderMenu();
    if (!this.isSelectionMode) this.toggleSelectionMode();
    this.selectedVideos.clear();
    this.cdr.detectChanges();
  }

  async onHeaderSelectAll(): Promise<void> {
    this.closeHeaderMenu();
    if (!this.isSelectionMode) this.toggleSelectionMode();
    this.selectedVideos.clear();
    this.selectAllVideos();

    // Prompt delete immediately (delete all together).
    await this.deleteSelectedVideos();
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // LIFECYCLE HOOKS
  // ═══════════════════════════════════════════════════════════════════════════════

  async ngOnInit() {
    // Load patient mode from storage
    this.syncPatientMode();
    
    // Listen for patient mode changes
    this.patientModeListener = (e: any) => {
      this.zone.run(() => {
        this.isPatientMode = !!e?.detail;
        this.cdr.detectChanges();
      });
    };
    window.addEventListener('patientMode-changed', this.patientModeListener);
    
    // Listen for video events
    window.addEventListener('video-added', this.onVideoAdded as any);
    window.addEventListener('videos-synced', this.onVideosSynced as any);
    window.addEventListener('video-deleted-universal', this.onVideoDeletedUniversal as any);
    
    // Wait for Firebase Auth to initialize, then load videos
    const currentUser = await this.firebaseService.waitForAuthInit(15000);
    if (currentUser) {
      this.attachVideosSubscription();
    } else {
      console.warn('User not authenticated, skipping video setup');
      this.videos = [];
      this.rebuildDisplay();
      this.prepareProgress();
      this.isLoading = false;
      this.cdr.detectChanges();
    }
    
    // Initial UI setup
    this.rebuildDisplay();
    this.prepareProgress();
  }

  ngAfterViewInit(): void {
    // Configure video elements for autoplay loop
    this.vidRefs.forEach(ref => {
      const v = ref.nativeElement;
      v.muted = true;
      v.loop = true;
      v.addEventListener('ended', () => { 
        v.currentTime = 0; 
        v.play().catch(() => {}); 
      });
    });

    // Jump to the first video
    setTimeout(() => {
      const startDisplay = this.videos.length > 1 ? 1 : 0;
      this.jumpToPage(startDisplay);
    }, 0);
  }

  ionViewWillEnter() {
    this.syncPatientMode();
    this.stopAllPatientGridVideos();
    this.cdr.detectChanges();
  }

  ngOnDestroy(): void {
    this.stopAllPatientGridVideos();
    this.clearVideoPreview();
    // Remove event listeners
    if (this.patientModeListener) {
      window.removeEventListener('patientMode-changed', this.patientModeListener);
    }
    window.removeEventListener('video-added', this.onVideoAdded as any);
    window.removeEventListener('videos-synced', this.onVideosSynced as any);
    window.removeEventListener('video-deleted-universal', this.onVideoDeletedUniversal as any);
    
    // Clean up subscriptions
    this.detachVideosSubscription();
    this.stopPeriodicSync();

  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // PATIENT MODE
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Load patient mode from storage */
  private syncPatientMode() {
    this.isPatientMode = localStorage.getItem('patientMode') === 'true';
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // VIDEO SUBSCRIPTION (Firebase)
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Subscribe to Firebase videos for real-time updates */
  private attachVideosSubscription() {
    try {
      this.detachVideosSubscription();
      
      const currentUser = this.firebaseService.getCurrentUser();
      if (!currentUser) {
        console.warn('No authenticated user, skipping video subscription');
        this.videos = [];
        this.rebuildDisplay();
        this.prepareProgress();
        this.isLoading = false;
        this.cdr.detectChanges();
        return;
      }
      
      // Subscribe to video changes
      this.videosUnsub = this.firebaseService.subscribeToVideos((items: any[]) => {
        this.updateVideosSmoothly(items || []);
        this.isLoading = false;
        this.cdr.detectChanges();
      });
    } catch (error) {
      console.error('Failed to subscribe to Firebase videos:', error);
      this.videos = [];
      this.rebuildDisplay();
      this.prepareProgress();
      this.isLoading = false;
      this.cdr.detectChanges();
    }
  }

  /** Unsubscribe from Firebase videos */
  private detachVideosSubscription() {
    try { 
      if (this.videosUnsub) this.videosUnsub(); 
    } catch {}
    this.videosUnsub = undefined;
  }

  /**
   * Smoothly update the videos list (only when data actually changes).
   * Maps Firebase data into the local `VideoView` format.
   */
  private updateVideosSmoothly(newVideos: any[]) {
    try {
      // Map Firebase data into `VideoView` objects
      const firebaseVideos: VideoView[] = newVideos.map((v: any) => {
        const labelRaw = v?.label ?? v?.title ?? v?.name;
        const label =
          labelRaw == null || labelRaw === ''
            ? undefined
            : String(labelRaw).trim() || undefined;
        return {
          id: v.id,
          path: '',
          label,
          createdAt: v.createdAt || v.timestamp || Date.now(),
          src: v.downloadURL || v.videoURL || v.videoUrl || v.video || v.src || v.url,
          poster: this.resolvePosterUrl(v),
        };
      });

      // Check if the list actually changed
      const videosChanged = this.haveVideosChanged(this.videos, firebaseVideos);
      if (!videosChanged) return;

      // Update the list (sorted newest-first)
      this.videos = firebaseVideos.sort((a, b) => b.createdAt - a.createdAt);
      
      // Rebuild the display list
      this.rebuildDisplay();
      this.prepareProgress();
      
      // Update the UI
      requestAnimationFrame(() => {
        this.cdr.detectChanges();
        this.generateThumbnailsForVideos();
      });
      
    } catch (error) {
      console.error('Error during smooth video update:', error);
    }
  }

  private resolvePosterUrl(v: any): string | undefined {
    const raw = v?.thumbnailUrl || v?.thumbnail || v?.thumb || v?.poster;
    const rawStr = raw != null ? String(raw) : '';
    const pub = this.extractCloudinaryPublicId(v);
    const looksLikeVideoAsset =
      !rawStr ||
      rawStr.toLowerCase().includes('/video/upload/') ||
      rawStr.toLowerCase().endsWith('.mp4') ||
      rawStr.toLowerCase().endsWith('.mov') ||
      rawStr.toLowerCase().endsWith('.webm');
    if (looksLikeVideoAsset && pub) {
      return this.cloudinaryService.getVideoThumbnail(pub, {
        so: 0,
        width: 480,
        crop: 'scale',
        quality: 'auto',
        format: 'jpg',
      });
    }
    return rawStr || undefined;
  }

  private extractCloudinaryPublicId(v: any): string | undefined {
    const direct = v?.cloudinaryPublicId;
    if (direct != null && String(direct).trim()) return String(direct).trim();
    const url = String(v?.videoUrl || v?.videoURL || v?.downloadURL || v?.src || '');
    const m = url.match(/\/video\/upload\/(?:v\d+\/)?(.+?)(?:\.[a-z0-9]+)?(?:\?|$)/i);
    return m?.[1] || undefined;
  }

  /** Check whether the videos list has changed */
  private haveVideosChanged(oldVideos: VideoView[], newVideos: VideoView[]): boolean {
    if (oldVideos.length !== newVideos.length) return true;
    
    for (let i = 0; i < oldVideos.length; i++) {
      if (oldVideos[i].id !== newVideos[i].id || 
          oldVideos[i].src !== newVideos[i].src || 
          oldVideos[i].label !== newVideos[i].label) {
        return true;
      }
    }
    return false;
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // PERIODIC REFRESH
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Start periodic refresh (deprecated - Firestore snapshot is realtime). */
  private startPeriodicRefresh() {
    // Intentionally disabled: onSnapshot already keeps videos up-to-date.
    this.stopPeriodicSync();
  }

  /** Stop periodic refresh */
  private stopPeriodicSync() {
    if (this.syncInterval) {
      clearInterval(this.syncInterval);
      this.syncInterval = null;
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // MANUAL REFRESH/SYNC
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Manually refresh videos */
  async refreshVideos() {
    try {
      await withSavingSpinner(this.loadingCtrl, async () => {
        this.attachVideosSubscription();
      }, 'Refreshing videos…');
      await this.notifyUser('Your videos were refreshed.', 'Saved');
    } catch (error) {
      console.error('Refresh failed:', error);
      await this.notifyUser('Could not refresh videos. Please try again.', "Couldn't save");
    }
  }

  /** Sync videos with Cloudinary */
  async manualSyncVideos() {
    try {
      let result = { added: 0, updated: 0, deleted: 0 };
      await withSavingSpinner(this.loadingCtrl, async () => {
        result = await this.firebaseService.syncVideosWithCloudinary();
        await this.firebaseService.syncDeletionsFromCloudinary();
      }, 'Syncing videos…');

      if (result.added > 0 || result.updated > 0 || result.deleted > 0) {
        await this.showSyncNotification(result);
        setTimeout(() => this.attachVideosSubscription(), 1000);
      } else {
        await this.notifyUser('All videos are already synchronized.', 'Saved');
      }
    } catch (error) {
      console.error('Manual sync failed:', error);
      await this.notifyUser('Sync failed. Please try again.', "Couldn't save");
    }
  }

  /** Show a sync result notification */
  private async showSyncNotification(syncResult: { added: number; updated: number; deleted: number }) {
    const message = `Sync complete: ${syncResult.added} added, ${syncResult.updated} updated, ${syncResult.deleted} deleted.`;
    await this.notifyUser(message, 'Saved');
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // DISPLAY HELPERS
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Rebuild the display list (adds padding for an infinite-loop effect) */
  private rebuildDisplay() {
    if (this.videos.length <= 1) {
      this.displayVideos = this.videos.slice();
    } else {
      // Put the last video at the start and the first at the end for seamless looping
      const first = this.videos[0];
      const last = this.videos[this.videos.length - 1];
      this.displayVideos = [last, ...this.videos, first];
    }
    this.cdr.detectChanges();
  }

  /** Convert a display index into the real video index */
  realIndex(displayIndex: number): number {
    const n = this.videos.length;
    if (n <= 1) return Math.max(0, Math.min(displayIndex, n - 1));
    if (displayIndex === 0) return n - 1;       // First display item = last video
    if (displayIndex === n + 1) return 0;       // Last display item = first video
    return displayIndex - 1;                     // Normal mapping
  }

  /** Prepare the progress array for all videos */
  private prepareProgress() {
    this.progress = this.videos.map(() => ({ current: 0, duration: 0 }));
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // SCROLL HANDLING (para sa reels-style viewing)
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Handle scroll events */
  onScroll(event: any): void {}

  /** Get reels container height */
  private reelsHeight(): number {
    return this.reelsEl?.nativeElement.clientHeight || 0;
  }

  /** Handle scroll end */
  onReelsScroll() {
    if (this.isJumping) return;
    if (this.scrollEndTimer) clearTimeout(this.scrollEndTimer);
    this.scrollEndTimer = setTimeout(() => this.onScrollSettled(), 120);
  }

  /** Handle when scrolling settles (snap to a page) */
  private onScrollSettled() {
    const el = this.reelsEl?.nativeElement;
    if (!el) return;
    const h = this.reelsHeight();
    if (h <= 0) return;

    const page = Math.round(el.scrollTop / h);
    const n = this.videos.length;

    if (n > 1) {
      // Handle infinite-loop wrapping
      if (page === 0) { this.jumpToPage(n); return; }
      if (page === n + 1) { this.jumpToPage(1); return; }
    }

    this.currentDisplayIndex = page;
    this.autoplayVisible(page);
  }

  /** Jump to a specific page (instant, no animation) */
  private jumpToPage(page: number) {
    const el = this.reelsEl?.nativeElement;
    const h = this.reelsHeight();
    if (!el || h <= 0) return;
    
    this.isJumping = true;
    el.scrollTo({ top: page * h, behavior: 'auto' });
    this.currentDisplayIndex = page;
    this.autoplayVisible(page);
    
    setTimeout(() => { this.isJumping = false; }, 0);
  }

  /** Autoplay the visible video and pause the others */
  private autoplayVisible(displayIndex: number) {
    this.vidRefs?.forEach((ref, i) => {
      const v = ref.nativeElement;
      if (i === displayIndex) v.play().catch(() => {});
      else v.pause();
    });
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // VIDEO UPLOAD
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Open the add-video menu */
  async openAddMenu() {
    if (this.isPatientMode) return;
    this.showAddMenuModal = true;
    this.cdr.detectChanges();
  }

  closeAddMenu() {
    this.showAddMenuModal = false;
    this.cdr.detectChanges();
  }

  onAddMenuPick(which: 'camera' | 'upload') {
    if (this.isPatientMode || this.uploadInProgress) return;
    this.closeAddMenu();
    this.cdr.detectChanges();

    // Wait for modal to close so Android keeps the user-gesture chain for camera/upload.
    window.setTimeout(() => {
      void this.beginVideoAcquisition(which);
    }, 320);
  }

  /** Hidden file inputs after camera/upload choice (web and native). */
  async onFilePicked(event: Event, source: 'camera' | 'upload') {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.pendingVideoSource = source;
    await this.onVideoFileReady(file);
    this.pendingVideoSource = null;
  }

  private async beginVideoAcquisition(which: 'camera' | 'upload'): Promise<void> {
    try {
      this.pendingVideoSource = which;
      const file =
        which === 'camera'
          ? await this.acquireVideoFromCamera()
          : await this.acquireVideoUpload();
      if (!file) {
        this.pendingVideoSource = null;
        return;
      }
      await this.onVideoFileReady(file);
      this.pendingVideoSource = null;
    } catch (error) {
      this.pendingVideoSource = null;
      if (this.isUserCancelled(error)) return;
      if (this.isVideoTooLongError(error)) {
        await this.showVideoDurationError();
        return;
      }
      console.error('Video acquisition failed:', error);
      const msg = this.describeAcquisitionError(error, which);
      await this.notifyUser(msg, "Couldn't open");
    }
  }

  private isVideoTooLongError(error: unknown): boolean {
    return error instanceof Error && error.message === 'VIDEO_TOO_LONG';
  }

  private describeAcquisitionError(error: unknown, which: 'camera' | 'upload'): string {
    if (error instanceof Error && error.message) {
      const m = error.message;
      if (m === 'VIDEO_TOO_LONG') {
        return 'Video must be 60 seconds or less';
      }
      if (m.includes('toLowerCase')) {
        return 'Could not open the selected video. Please try another file.';
      }
      if (m === 'Invalid video file selected' || m === 'Selected video file is empty') {
        return m;
      }
      if (m === 'Please choose a valid video file.') {
        return m;
      }
      if (
        m.includes('Could not read the selected video') ||
        /failed to fetch/i.test(m) ||
        /could not read/i.test(m)
      ) {
        return 'Could not read this video file. Please try another file.';
      }
      if (which === 'upload') {
        return m || 'Could not upload this video. Please try again.';
      }
      return m;
    }
    return which === 'upload'
      ? 'Could not upload this video. Please try again.'
      : 'Could not open the camera. Please try again.';
  }

  private async acquireVideoFromCamera(): Promise<File | null> {
    const input = this.cameraInput?.nativeElement;
    if (!input) {
      throw new Error('Camera input is not ready. Please try again.');
    }
    if (Capacitor.getPlatform() === 'web') {
      return this.pickFileViaHiddenInput(input);
    }
    try {
      return await this.pickFileViaHiddenInput(input);
    } catch {
      return await this.mediaService.recordVideoWithDeviceCamera(VideoMemoriesPage.MAX_VIDEO_SECONDS);
    }
  }

  /** Upload: file picker on web; native tries hidden input first, then FilePicker.pickFiles. */
  private async acquireVideoUpload(): Promise<File | null> {
    const input = this.uploadInput?.nativeElement;
    if (!input) {
      throw new Error('File picker is not ready. Please try again.');
    }
    try {
      const file = await this.pickFileViaHiddenInput(input);
      if (file) return file;
      return null;
    } catch (inputErr) {
      if (!Capacitor.isNativePlatform()) {
        throw inputErr;
      }
      return await this.mediaService.pickVideoForUpload(VideoMemoriesPage.MAX_VIDEO_SECONDS);
    }
  }

  private pickFileViaHiddenInput(input?: HTMLInputElement | null): Promise<File | null> {
    return new Promise((resolve, reject) => {
      if (!input) {
        reject(new Error('File picker is not ready'));
        return;
      }

      let settled = false;
      const finish = (file: File | null) => {
        if (settled) return;
        settled = true;
        window.removeEventListener('focus', onRefocus, true);
        resolve(file);
      };

      const onRefocus = () => {
        window.setTimeout(() => {
          if (!settled && (!input.files || input.files.length === 0)) {
            finish(null);
          }
        }, 400);
      };

      const handler = () => {
        window.removeEventListener('focus', onRefocus, true);
        const file = input.files?.[0] ?? null;
        input.value = '';
        input.removeEventListener('change', handler);
        finish(file);
      };

      input.addEventListener('change', handler, { once: true });
      window.addEventListener('focus', onRefocus, true);

      try {
        input.click();
      } catch (err) {
        window.removeEventListener('focus', onRefocus, true);
        input.removeEventListener('change', handler);
        reject(err instanceof Error ? err : new Error('Could not open file picker'));
      }
    });
  }

  private async onVideoFileReady(file: File): Promise<void> {
    if (this.uploadInProgress) return;

    const loader = await this.loadingCtrl.create({
      message: 'Checking video…',
      backdropDismiss: false,
    });
    await loader.present();

    try {
      const ok = await this.validateVideoFile(file);
      if (!ok) return;

      this.clearVideoPreview();
      this.pendingUploadFile = file;
      this.previewObjectUrl = URL.createObjectURL(file);
      this.previewVideoUrl = this.previewObjectUrl;
      this.showVideoPreviewModal = true;
      this.cdr.detectChanges();
    } finally {
      try {
        await loader.dismiss();
      } catch {
        /* ignore */
      }
    }
  }

  cancelVideoPreview(): void {
    if (this.uploadInProgress) return;
    this.clearVideoPreview();
    this.pendingUploadFile = null;
    this.cdr.detectChanges();
  }

  confirmVideoPreview(): void {
    if (!this.pendingUploadFile || this.uploadInProgress) return;
    this.showVideoPreviewModal = false;
    this.uploadTitleValue = '';
    this.showUploadTitleModal = true;
    this.cdr.detectChanges();
  }

  private clearVideoPreview(): void {
    this.showVideoPreviewModal = false;
    this.previewVideoUrl = null;
    if (this.previewObjectUrl) {
      try {
        URL.revokeObjectURL(this.previewObjectUrl);
      } catch {
        /* ignore */
      }
      this.previewObjectUrl = null;
    }
  }

  cancelUploadTitle(): void {
    if (this.uploadInProgress) return;
    this.pendingUploadFile = null;
    this.uploadTitleValue = '';
    this.showUploadTitleModal = false;
    this.clearVideoPreview();
    this.cdr.detectChanges();
  }

  async confirmUploadWithTitle(): Promise<void> {
    if (!this.pendingUploadFile || this.uploadInProgress) return;

    const file = this.pendingUploadFile;
    const label = (this.uploadTitleValue || '').trim() || undefined;
    this.uploadInProgress = true;

    try {
      await withSavingSpinner(
        this.loadingCtrl,
        async () => {
          await this.saveVideoFile(file, label);
        },
        'Uploading video…'
      );

      this.pendingUploadFile = null;
      this.uploadTitleValue = '';
      this.showUploadTitleModal = false;
      this.clearVideoPreview();
      this.cdr.detectChanges();

      await this.notifyUser('Video saved successfully.', 'Saved');
    } catch (error) {
      console.error('Failed to save video:', error);
      const msg = error instanceof Error ? error.message : 'Video upload failed. Please try again.';
      await this.notifyUser(msg, "Couldn't save");
    } finally {
      this.uploadInProgress = false;
    }
  }

  private isUserCancelled(error: unknown): boolean {
    const msg =
      typeof error === 'string'
        ? error.toLowerCase()
        : typeof (error as Error)?.message === 'string'
          ? (error as Error).message.toLowerCase()
          : '';
    return msg === 'cancelled' || msg.includes('cancel');
  }

  /** Validate video type + size + duration (max 60 seconds). */
  private async validateVideoFile(file: File | null | undefined): Promise<boolean> {
    if (!file || !(file instanceof Blob) || file.size <= 0) {
      await this.notifyUser('The selected file is empty or invalid.', "Couldn't open");
      return false;
    }

    if (!this.isVideoFile(file)) {
      await this.notifyUser('Please choose a valid video file.', "Couldn't open");
      return false;
    }

    if (file.size > VideoMemoriesPage.MAX_VIDEO_BYTES) {
      const mb = Math.round(VideoMemoriesPage.MAX_VIDEO_BYTES / (1024 * 1024));
      await this.notifyUser(`Video is too large. Please upload ${mb}MB or less.`, "Couldn't save");
      return false;
    }

    return await this.validateVideoDuration(file);
  }

  private isVideoFile(file: File): boolean {
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    if (type.startsWith('video/')) return true;
    const hasVideoExt = /\.(mp4|mov|3gp|3gpp|mkv|webm|m4v)$/i.test(name);
    if (hasVideoExt) return true;
    // Realme / Android gallery often returns application/octet-stream for valid videos.
    if (type === 'application/octet-stream' && file.size > 0 && name.length > 0) {
      return true;
    }
    return false;
  }

  /** Validate video duration (max 60 seconds) + 720p max resolution. */
  private async validateVideoDuration(file: File): Promise<boolean> {
    return new Promise((resolve) => {
      const video = document.createElement('video');
      video.preload = 'metadata';
      const url = URL.createObjectURL(file);
      
      video.onloadedmetadata = () => {
        try { URL.revokeObjectURL(url); } catch {}
        if (!Number.isFinite(video.duration) || video.duration <= 0) {
          void this.notifyUser('Could not read this video. Please try another file.', "Couldn't open");
          resolve(false);
          return;
        }
        if (video.duration > VideoMemoriesPage.MAX_VIDEO_SECONDS + 0.05) {
          void this.showVideoDurationError();
          resolve(false);
          return;
        }

        const w = Number(video.videoWidth || 0);
        const h = Number(video.videoHeight || 0);
        const longEdge = Math.max(w, h);
        const shortEdge = Math.min(w, h);
        if (
          (w > 0 && h > 0) &&
          (longEdge > VideoMemoriesPage.MAX_VIDEO_LONG_EDGE || shortEdge > VideoMemoriesPage.MAX_VIDEO_SHORT_EDGE)
        ) {
          void this.confirmService.notify(
            'Videos must be 720p max. Please export/record at 720p and try again.',
            'Video quality too high'
          );
          resolve(false);
        } else {
          resolve(true);
        }
      };
      
      video.onerror = () => {
        console.error('Error loading video metadata');
        try { URL.revokeObjectURL(url); } catch {}
        void this.notifyUser('Could not read this video. Please try another file.', "Couldn't open");
        resolve(false);
      };
      
      video.src = url;
    });
  }

  /** Show an error alert when the video is too long (before preview). */
  private async showVideoDurationError() {
    await this.confirmService.notify('Video must be 60 seconds or less', 'Please check');
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // REELS VIEWER
  // ═══════════════════════════════════════════════════════════════════════════════

  openReelsAt(index: number): void {
    this.stopAllPatientGridVideos();
    this.reelsActiveIndex = Math.max(0, Math.min(index, this.videos.length - 1));
    this.reelsUserPaused = false;
    this.reelsIsPlaying = true;
    this.reelsMuted = false;
    this.showReelsMenu = false;
    this.reelsActiveCurrent = 0;
    this.reelsActiveDuration = 0;
    this.reelsIsRenaming = false;
    this.reelsRenameValue = '';
    this.showReels = true;
    this.cdr.detectChanges();

    setTimeout(() => {
      const feed = this.reelsEl?.nativeElement;
      if (!feed) return;
      const h = feed.clientHeight || window.innerHeight;
      feed.scrollTo({ top: this.reelsActiveIndex * h, behavior: 'auto' });
      // Ensure reels have audio by default (gallery previews are the muted ones).
      try {
        this.reelVideoRefs?.forEach((r) => (r.nativeElement.muted = false));
      } catch {}
      this.syncReelsPlayback();
    }, 0);
  }

  closeReels(): void {
    // Make close feel instant: hide first, then pause/cleanup next frame.
    this.stopAllPatientGridVideos();
    this.showReels = false;
    this.showReelsMenu = false;
    this.openRowMenuVideoId = null;
    this.reelsIsRenaming = false;
    this.reelsRenameValue = '';
    if (this.reelsSnapTimer) {
      clearTimeout(this.reelsSnapTimer);
      this.reelsSnapTimer = null;
    }
    this.cdr.detectChanges();
    requestAnimationFrame(() => this.pauseAllReels());
  }

  onReelsFeedScroll(): void {
    this.syncReelsPlayback();

    // Force a clean snap so you never see prev/next "slivers".
    // Some mobile browsers still allow partial overscroll even with CSS scroll-snap.
    if (this.reelsSnapTimer) clearTimeout(this.reelsSnapTimer);
    this.reelsSnapTimer = setTimeout(() => {
      this.snapReelsNow();
    }, 120);
  }

  snapReelsNow(): void {
    if (!this.showReels) return;
    if (this.isSnappingReels) return;
    this.isSnappingReels = true;
    try {
      const feed = this.reelsEl?.nativeElement;
      if (!feed) return;
      const h = feed.getBoundingClientRect().height || feed.clientHeight || window.innerHeight;
      if (h <= 0) return;
      const maxIdx = Math.max(0, this.videos.length - 1);
      const idx = Math.max(0, Math.min(Math.round(feed.scrollTop / h), maxIdx));
      // Use auto snap to avoid bounce “peeking” at rest.
      feed.scrollTo({ top: idx * h, behavior: 'auto' });
    } catch {
      // ignore
    } finally {
      // release next frame
      requestAnimationFrame(() => {
        this.isSnappingReels = false;
      });
    }
  }

  toggleReelMute(_: number): void {
    this.reelsMuted = !this.reelsMuted;
    this.reelVideoRefs?.forEach((r) => (r.nativeElement.muted = this.reelsMuted));
  }

  toggleReelsPlayPause(ev?: Event): void {
    try {
      ev?.stopPropagation();
    } catch {
      /* noop */
    }
    const v = this.reelVideoRefs?.get(this.reelsActiveIndex)?.nativeElement;
    if (!v) return;
    if (v.paused) {
      this.reelsUserPaused = false;
      v.play()
        .then(() => {
          this.reelsIsPlaying = true;
          this.cdr.detectChanges();
        })
        .catch(() => {});
    } else {
      try {
        v.pause();
      } catch {
        /* noop */
      }
      this.reelsUserPaused = true;
      this.reelsIsPlaying = false;
      this.cdr.detectChanges();
    }
  }

  onReelPlayStateChange(index: number, playing: boolean): void {
    if (!this.showReels || index !== this.reelsActiveIndex) return;
    this.reelsIsPlaying = playing;
    if (playing) this.reelsUserPaused = false;
    this.cdr.detectChanges();
  }

  toggleReelsMenu(ev: Event): void {
    try { ev.stopPropagation(); } catch {}
    this.showReelsMenu = !this.showReelsMenu;
    this.cdr.detectChanges();
  }

  onReelsEdit(): void {
    this.showReelsMenu = false;
    const idx = this.reelsActiveIndex;
    const v = this.videos[idx];
    if (!v) return;
    this.reelsIsRenaming = true;
    this.reelsRenameValue = (v.label || '').trim();
    this.cdr.detectChanges();
  }

  async onReelsDelete(): Promise<void> {
    this.showReelsMenu = false;
    if (this.isPatientMode) return;
    const idx = this.reelsActiveIndex;
    if (!this.videos[idx]) return;
    await this.deleteVideoFromGallery(idx);
  }

  cancelReelsRename(): void {
    this.reelsIsRenaming = false;
    this.reelsRenameValue = '';
    this.cdr.detectChanges();
  }

  async saveReelsRename(): Promise<void> {
    if (this.isPatientMode) return;
    const idx = this.reelsActiveIndex;
    const v = this.videos[idx];
    if (!v) return;
    const newLabel = (this.reelsRenameValue || '').trim();
    try {
      await this.firebaseService.updateVideoMetadata(v.id, { title: newLabel || undefined });
      this.videos[idx].label = newLabel || undefined;
      this.reelsIsRenaming = false;
      this.reelsRenameValue = '';
      this.cdr.detectChanges();
      await this.toast('Video title updated!', 'success');
    } catch (e) {
      console.error('Failed to rename video:', e);
      await this.toast('Failed to update video title. Please try again.', 'danger');
    }
  }

  formatReelsTime(seconds: number): string {
    const s = Math.max(0, Math.floor(Number(seconds || 0)));
    const mm = Math.floor(s / 60);
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
  }

  onReelLoadedMeta(i: number): void {
    if (!this.showReels) return;
    if (i !== this.reelsActiveIndex) return;
    const v = this.reelVideoRefs?.get(i)?.nativeElement;
    if (!v) return;
    this.reelsActiveDuration = isFinite(v.duration) ? (v.duration || 0) : 0;
    if (this.reelsActiveCurrent > this.reelsActiveDuration) this.reelsActiveCurrent = 0;
    this.cdr.detectChanges();
  }

  onReelTimeUpdate(i: number): void {
    if (!this.showReels) return;
    if (i !== this.reelsActiveIndex) return;
    const v = this.reelVideoRefs?.get(i)?.nativeElement;
    if (!v) return;
    this.reelsActiveCurrent = v.currentTime || 0;
    if (!this.reelsActiveDuration && isFinite(v.duration)) {
      this.reelsActiveDuration = v.duration || 0;
    }
  }

  onReelsSeek(ev: CustomEvent): void {
    const value = Number((ev.detail as any)?.value ?? 0);
    const v = this.reelVideoRefs?.get(this.reelsActiveIndex)?.nativeElement;
    if (!v) return;
    try {
      v.currentTime = Math.max(0, Math.min(value, isFinite(v.duration) ? v.duration : value));
      this.reelsActiveCurrent = v.currentTime || 0;
    } catch {}
  }

  private pauseAllReels(): void {
    this.reelVideoRefs?.forEach((r) => {
      try { r.nativeElement.pause(); } catch {}
    });
  }

  private syncReelsPlayback(): void {
    const feed = this.reelsEl?.nativeElement;
    if (!feed) return;
    const h = feed.clientHeight || window.innerHeight;
    const idx = Math.max(0, Math.min(Math.round(feed.scrollTop / Math.max(h, 1)), this.videos.length - 1));
    const indexChanged = idx !== this.reelsActiveIndex;
    this.reelsActiveIndex = idx;
    if (indexChanged) {
      this.reelsUserPaused = false;
      this.reelsActiveCurrent = 0;
      this.reelsActiveDuration = 0;
    }

    this.reelVideoRefs?.forEach((r, i) => {
      const v = r.nativeElement;
      v.muted = this.reelsMuted;
      v.playsInline = true;
      if (i === idx) {
        if (this.reelsUserPaused) {
          try {
            v.pause();
          } catch {
            /* noop */
          }
          this.reelsIsPlaying = false;
        } else {
          v.play()
            .then(() => {
              this.reelsIsPlaying = true;
              this.cdr.detectChanges();
            })
            .catch(() => {});
        }
      } else {
        try {
          v.pause();
        } catch {
          /* noop */
        }
        try {
          v.currentTime = 0;
        } catch {
          /* noop */
        }
      }
    });
  }

  /**
   * Save the video file to Cloudinary and Firebase.
   * Returns the created `VideoView` object.
   */
  private async saveVideoFile(file: File, label?: string): Promise<VideoView> {
    try {
      // Upload to Cloudinary
      const uploadResult = await this.firebaseService.uploadVideoToCloudinaryFixed(file, label);
      
      // Build video metadata
      const meta: VideoMeta = {
        id: uploadResult.id,
        path: '',
        label: (uploadResult.title || '').trim() || undefined,
        createdAt: Date.now(),
        poster: uploadResult.thumbnailUrl
      };

      const videoView: VideoView = {
        ...meta,
        src: uploadResult.videoUrl
      };

      // Verify the video was saved to Firestore
      const isSaved = await this.firebaseService.verifyVideoSaved(uploadResult.id);
      if (!isSaved) {
        throw new Error('Video upload failed — it was not saved to the database');
      }

      // Dispatch an event for other components
      window.dispatchEvent(new CustomEvent('video-added', { 
        detail: { meta, src: uploadResult.videoUrl } 
      }));

      return videoView;
    } catch (error) {
      console.error('Cloudinary video upload failed:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error occurred';
      throw new Error(`Failed to save video: ${errorMessage}`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // VIDEO EDITING
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Start editing a video's title */
  startEdit(displayIdx: number) {
    if (this.isPatientMode) return;
    const ri = this.realIndex(displayIdx);
    this.editingIndex = ri;
    this.editLabel = (this.videos[ri].label || '').trim();
  }

  /** Handle edit input changes */
  onEditLabelInput(ev: any) {
    const val = ev?.detail?.value ?? ev?.target?.value ?? '';
    this.editLabel = val;
  }

  /** Save the edited title */
  async saveEdit(realIdx: number) {
    if (this.editingIndex !== realIdx) return;
    const newLabel = (this.editLabel || '').trim();
    const video = this.videos[realIdx];
    
    try {
      // Update in Firebase
      await this.firebaseService.updateVideoMetadata(video.id, { title: newLabel || undefined });
      
      // Update local state
      this.videos[realIdx].label = newLabel || undefined;
      this.editingIndex = null;
      this.editLabel = '';
      
      await this.toast('Video title updated!', 'success');
      this.cdr.detectChanges();
    } catch (error) {
      console.error('Failed to update video title:', error);
      await this.toast('Failed to update video title. Please try again.', 'danger');
    }
  }

  /** Cancel editing */
  cancelEdit() {
    this.editingIndex = null;
    this.editLabel = '';
  }

  onCancelMouseDown() { 
    this.cancelPressed = true; 
  }

  onInputBlur(realIdx: number) {
    if (this.cancelPressed) {
      this.cancelPressed = false;
      this.cancelEdit();
      return;
    }
    this.saveEdit(realIdx);
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // TITLE EXPANSION (Patient Mode)
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Check whether the title is expanded */
  isTitleExpanded(displayIdx: number): boolean {
    return this.expandedTitleIndex === displayIdx;
  }

  /** Handle title tap (edit or expand) */
  onTitleTap(displayIdx: number) {
    if (!this.isPatientMode) {
      this.startEdit(displayIdx);
      return;
    }
    this.expandedTitleIndex = (this.expandedTitleIndex === displayIdx) ? null : displayIdx;
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // VIDEO DELETION
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Delete a video from the reels view */
  async deleteVideo(displayIdx: number) {
    if (this.isPatientMode) return;
    const ri = this.realIndex(displayIdx);
    const item = this.videos[ri];
    if (!item) return;

    const ok = await this.confirmService.confirm({
      title: 'Delete this video?',
      message: 'This will remove the video from your device.',
      confirmText: 'Delete',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    // Delete the local file (if present)
    try { 
      await Filesystem.deleteFile({ path: item.path, directory: Directory.Data }); 
    } catch {}

    // Remove from the local list
    this.videos.splice(ri, 1);
    this.prepareProgress();
    this.rebuildDisplay();

    if (this.expandedTitleIndex === displayIdx) this.expandedTitleIndex = null;

    this.cdr.detectChanges();
    setTimeout(() => this.jumpToPage(this.videos.length > 1 ? 1 : 0), 0);
  }

  /** Delete a video from the gallery view */
  async deleteVideoFromGallery(index: number) {
    if (this.isPatientMode) return;

    const video = this.videos[index];
    if (!video) return;

    const ok = await this.confirmService.confirm({
      title: 'Delete video?',
      message: `Remove “${video.label || 'this video'}” from your memories? This can’t be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (ok) await this.performDeleteVideo(index);
  }

  /** Perform video deletion */
  private async performDeleteVideo(index: number) {
    try {
      const video = this.videos[index];
      if (!video) return;

      await withDeletingSpinner(this.loadingCtrl, async () => {
        const success = await this.firebaseService.universalDeleteVideo(video.id);
        if (!success) throw new Error('Universal deletion failed');
      });

      await this.toast('Video deleted from all platforms!', 'success');

      if (this.selectedVideo && this.selectedVideo.id === video.id) {
        this.closeDetailView();
      }

      this.cdr.detectChanges();
    } catch (error) {
      console.error('Failed to delete video:', error);
      await this.toast('Failed to delete video. Please try again.', 'danger');
    }
  }

  /** Delete a video from the detail view */
  async deleteVideoFromDetail(video: any) {
    if (!video) return;
    
    const ok = await this.confirmService.confirm({
      title: 'Delete video?',
      message: `Remove “${video.label || 'this video'}”? This can’t be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    try {
      if (video.id) {
        await withDeletingSpinner(this.loadingCtrl, async () => {
          const success = await this.firebaseService.deleteVideoFromCloudinary(video.id);
          if (!success) throw new Error('Deletion failed');
        });
        this.closeDetailView();
        await this.toast('Video deleted!', 'success');
        setTimeout(() => this.attachVideosSubscription(), 1000);
      }
    } catch (err) {
      console.error('Failed to delete video:', err);
      await this.toast('Failed to delete video. Please try again.', 'danger');
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // SELECTION MODE (Bulk Delete)
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Toggle selection mode on/off */
  toggleSelectionMode() {
    this.openRowMenuVideoId = null;
    this.isSelectionMode = !this.isSelectionMode;
    if (!this.isSelectionMode) {
      this.selectedVideos.clear();
    }
    this.cdr.detectChanges();
  }

  /** Exit multi-select without toggling if already off */
  cancelSelectionMode(): void {
    this.openRowMenuVideoId = null;
    this.isSelectionMode = false;
    this.selectedVideos.clear();
    this.cdr.detectChanges();
  }

  onSelectionCheckboxChange(ev: CustomEvent, videoId: string): void {
    const id = (videoId || '').trim();
    if (!id) return;
    const checked = !!(ev as any).detail?.checked;
    if (checked) this.selectedVideos.add(id);
    else this.selectedVideos.delete(id);
    this.cdr.detectChanges();
  }

  /** Toggle selection for a video (multi-select) */
  toggleVideoSelection(videoId: string) {
    const id = (videoId || '').trim();
    if (!id) return;
    if (this.selectedVideos.has(id)) {
      this.selectedVideos.delete(id);
    } else {
      this.selectedVideos.add(id);
    }
    this.cdr.detectChanges();
  }

  /** Select all videos in the list (for bulk actions) */
  selectAllVideos() {
    this.videos.forEach(video => {
      this.selectedVideos.add(video.id);
    });
    this.cdr.detectChanges();
  }

  /** Delete all selected videos */
  async deleteSelectedVideos() {
    if (this.selectedVideos.size === 0) return;

    const n = this.selectedVideos.size;
    const ok = await this.confirmService.confirm({
      title: 'Delete videos?',
      message: `Delete ${n} selected video${n === 1 ? '' : 's'}? This can’t be undone.`,
      confirmText: 'Delete',
      cancelText: 'Cancel',
      tone: 'danger'
    });
    if (!ok) return;

    const idsToDelete = Array.from(this.selectedVideos);
    let deletedCount = 0;

    await withDeletingSpinner(this.loadingCtrl, async () => {
      for (const id of idsToDelete) {
        try {
          const success = await this.firebaseService.universalDeleteVideo(id);
          if (success) deletedCount++;
        } catch (e) {
          console.error('Error deleting a video:', e);
        }
      }
    });

    this.selectedVideos.clear();
    this.isSelectionMode = false;

    await this.toast(`${deletedCount} video(s) deleted!`, 'success');
    this.cdr.detectChanges();
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // DETAIL MODAL
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Open the detail view for a video */
  openDetailView(video: VideoView, index: number) {
    this.selectedVideo = video;
    this.selectedVideoIndex = index;
    this.showDetailModal = true;
    this.editLabel = video.label || '';
  }

  /** Close the detail view */
  closeDetailView() {
    this.showDetailModal = false;
    this.selectedVideo = null;
    this.selectedVideoIndex = -1;
    this.isDetailVideoPlaying = false;
    this.detailVideoCurrent = 0;
    this.detailVideoDuration = 0;
  }

  /** Handle when the detail video metadata has loaded */
  onDetailVideoLoaded() {
    const video = this.detailVideoRef?.nativeElement;
    if (video) {
      this.detailVideoDuration = video.duration || 0;
    }
  }

  /** Handle detail video time updates */
  onDetailVideoTimeUpdate() {
    const video = this.detailVideoRef?.nativeElement;
    if (video) {
      this.detailVideoCurrent = video.currentTime || 0;
    }
  }

  /** Toggle play/pause in the detail view */
  toggleDetailVideoPlay() {
    const video = this.detailVideoRef?.nativeElement;
    if (!video) return;

    if (this.isDetailVideoPlaying) {
      video.pause();
      this.isDetailVideoPlaying = false;
    } else {
      video.play().then(() => {
        this.isDetailVideoPlaying = true;
      }).catch(() => {
        this.isDetailVideoPlaying = false;
      });
    }
  }

  /** Seek within the detail video */
  onDetailVideoSeek(event: CustomEvent) {
    const video = this.detailVideoRef?.nativeElement;
    if (!video) return;

    const value = Number(event.detail?.value || 0);
    video.currentTime = value;
    this.detailVideoCurrent = value;
  }

  /** Go to the previous video in the detail view */
  goToPreviousVideo() {
    if (this.selectedVideoIndex > 0) {
      const prevIndex = this.selectedVideoIndex - 1;
      this.openDetailView(this.videos[prevIndex], prevIndex);
    }
  }

  /** Go to the next video in the detail view */
  goToNextVideo() {
    if (this.selectedVideoIndex < this.videos.length - 1) {
      const nextIndex = this.selectedVideoIndex + 1;
      this.openDetailView(this.videos[nextIndex], nextIndex);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // EDIT MODAL
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Open the edit modal */
  editVideo(video: any) {
    if (!video) return;
    this.videoBeingEdited = video;
    this.editVideoTitle = video.label || '';
    this.showEditModal = true;
  }

  /** Close the edit modal */
  closeEditModal() {
    this.showEditModal = false;
    this.videoBeingEdited = null;
    this.editVideoTitle = '';
  }

  /** Save video edits */
  async saveVideoEdit() {
    if (!this.videoBeingEdited || this.uploadInProgress) return;

    const newLabel = (this.editVideoTitle || '').trim();
    const videoId = this.videoBeingEdited.id;

    try {
      await withSavingSpinner(
        this.loadingCtrl,
        async () => {
          if (videoId) {
            await this.firebaseService.updateVideoMetadata(videoId, {
              title: newLabel || undefined,
            });
          }

          this.videoBeingEdited!.label = newLabel || undefined;

          const idx = this.videos.findIndex((v) => v.id === videoId);
          if (idx >= 0) {
            this.videos[idx].label = newLabel || undefined;
          }

          if (this.selectedVideo && this.selectedVideo.id === videoId) {
            this.selectedVideo.label = newLabel || undefined;
          }

          this.prepareProgress();
          this.rebuildDisplay();
          this.cdr.detectChanges();
        },
        'Saving…'
      );

      await this.notifyUser('Video updated.', 'Saved');
      this.closeEditModal();
    } catch (err) {
      console.error('Failed to update video:', err);
      await this.notifyUser('Failed to update video. Please try again.', "Couldn't save");
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // VIDEO PLAYBACK HANDLERS
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Handle when video metadata has loaded */
  onLoadedMeta(displayIdx: number) {
    const v = this.getVideo(displayIdx);
    if (!v) return;
    const dur = isFinite(v.duration) ? v.duration : 0;
    const ri = this.realIndex(displayIdx);
    this.ensureProgressIndex(ri);
    this.progress[ri].duration = dur > 0 ? dur : 0;
  }

  /** Handle video time updates */
  onTimeUpdate(displayIdx: number) {
    const v = this.getVideo(displayIdx);
    if (!v) return;
    const ri = this.realIndex(displayIdx);
    this.ensureProgressIndex(ri);
    this.progress[ri].current = v.currentTime || 0;
    if (!this.progress[ri].duration && isFinite(v.duration)) {
      this.progress[ri].duration = v.duration || 0;
    }
  }

  /** Handle seek slider changes */
  onSeek(ev: CustomEvent, displayIdx: number) {
    const value = (ev.detail as any).value ?? 0;
    const v = this.getVideo(displayIdx);
    if (!v) return;
    v.currentTime = Number(value) || 0;
    const ri = this.realIndex(displayIdx);
    this.ensureProgressIndex(ri);
    this.progress[ri].current = v.currentTime;
  }

  /** Handle video tap (play/pause) */
  onVideoTap(displayIdx: number) {
    const v = this.getVideo(displayIdx);
    if (!v) return;
    if (v.paused) v.play().catch(() => {});
    else v.pause();
  }

  /** Check whether a video is playing */
  isPlaying(displayIdx: number): boolean {
    const v = this.getVideo(displayIdx);
    return !!v && !v.paused && !v.ended && v.currentTime > 0;
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // EVENT HANDLERS (Custom Events)
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Handle the \"video-added\" event */
  private onVideoAdded = (e: CustomEvent) => {
    try {
      const detail: any = (e as any).detail;
      if (!detail || !detail.meta || !detail.src) return;
      
      const newVid: VideoView = {
        id: detail.meta.id,
        path: detail.meta.path,
        label: detail.meta.label,
        createdAt: detail.meta.createdAt,
        poster: detail.meta.poster || detail.meta.thumbnailUrl || detail.thumbnail || detail.thumb,
        src: detail.src || detail.meta.videoUrl || detail.meta.downloadURL || detail.meta.videoURL || detail.url
      };
      
      // Don't add duplicates
      if (this.videos.some(v => v.id === newVid.id)) return;
      
      this.videos.unshift(newVid);
      
      // Generate a thumbnail if missing
      if (!newVid.poster && newVid.src) {
        this.generateThumbnailFromVideo(newVid.src).then((dataUrl) => {
          if (dataUrl) {
            newVid.poster = dataUrl;
            this.cdr.detectChanges();
          }
        }).catch(() => {});
      }
      
      this.displayVideos = this.makeLoopDisplay(this.videos);
      this.progress.unshift({ current: 0, duration: 0 });
      this.cdr.detectChanges();
    } catch (error) {
      console.error('Error handling video-added event:', error);
    }
  }

  /** Handle the \"video-deleted-universal\" event */
  private onVideoDeletedUniversal = (e: CustomEvent) => {
    try {
      const detail: any = (e as any).detail;
      
      if (detail?.videoId) {
        const videoIndex = this.videos.findIndex(v => v.id === detail.videoId);
        if (videoIndex !== -1) {
          this.videos.splice(videoIndex, 1);
          this.rebuildDisplay();
          this.prepareProgress();
          this.cdr.detectChanges();
          
          // Close the detail view if this video is currently selected
          if (this.selectedVideo && this.selectedVideo.id === detail.videoId) {
            this.closeDetailView();
          }
          
          const message = detail.cloudinaryDeleted && detail.firebaseDeleted
            ? 'Video deleted from all platforms'
            : 'Video deleted (some platforms may have failed)';
          
          this.toast(message, detail.cloudinaryDeleted && detail.firebaseDeleted ? 'success' : 'warning');
        }
      }
    } catch (error) {
      console.error('Error handling universal deletion event:', error);
    }
  };

  /** Handle the \"videos-synced\" event */
  private onVideosSynced = (e: CustomEvent) => {
    try {
      const detail: any = (e as any).detail;
      
      // Handle deleted videos
      if (Array.isArray(detail?.deletedIds) && detail.deletedIds.length > 0) {
        const ids: string[] = detail.deletedIds;
        let removed = 0;
        ids.forEach(id => {
          const idx = this.videos.findIndex(v => v.id === id);
          if (idx !== -1) {
            this.videos.splice(idx, 1);
            removed++;
          }
        });
        if (removed > 0) {
          this.prepareProgress();
          this.rebuildDisplay();
          this.showSyncNotification({ added: 0, updated: 0, deleted: removed }).catch(() => {});
        }
      }

      // Handle added/updated videos
      if (detail.added > 0 || detail.updated > 0) {
        this.showSyncNotification(detail);
        setTimeout(() => this.attachVideosSubscription(), 1000);
      }
    } catch (error) {
      console.error('Error handling videos-synced event:', error);
    }
  }

  // ═══════════════════════════════════════════════════════════════════════════════
  // UTILITY FUNCTIONS
  // ═══════════════════════════════════════════════════════════════════════════════

  /** Build a looped display array (padding for infinite scroll) */
  private makeLoopDisplay(list: VideoView[]): VideoView[] {
    if (!list || list.length <= 1) return (list || []).slice();
    const first = list[0];
    const last = list[list.length - 1];
    return [last, ...list, first];
  }

  /** Get a video element by display index */
  private getVideo(displayIdx: number): HTMLVideoElement | null {
    const ref = this.vidRefs?.get(displayIdx);
    return ref?.nativeElement ?? null;
  }

  /** Ensure a progress entry exists for the given index */
  private ensureProgressIndex(realIdx: number) {
    if (!this.progress[realIdx]) {
      this.progress[realIdx] = { current: 0, duration: 0 };
    }
  }

  /** Generate a thumbnail from a video URL (first frame at 0s, then fallbacks). */
  private generateThumbnailFromVideo(videoUrl: string): Promise<string | null> {
    return new Promise((resolve) => {
      try {
        const video = document.createElement('video') as HTMLVideoElement;
        video.crossOrigin = 'anonymous';
        video.preload = 'auto';
        video.muted = true;
        video.playsInline = true;
        video.src = videoUrl;

        const cleanup = () => {
          try {
            video.pause();
          } catch {
            /* ignore */
          }
          video.removeAttribute('src');
          try {
            video.load();
          } catch {
            /* ignore */
          }
        };

        const captureFrame = (): string | null => {
          try {
            const w = video.videoWidth || 0;
            const h = video.videoHeight || 0;
            if (w <= 0 || h <= 0) return null;
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return null;
            ctx.drawImage(video, 0, 0, w, h);
            return canvas.toDataURL('image/jpeg', 0.82);
          } catch {
            return null;
          }
        };

        const seekTimes = [0, 0.05, 0.1, 0.25, 0.5, 1];
        let idx = 0;
        let settled = false;

        const finish = (url: string | null) => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(url);
        };

        const tryNextSeek = () => {
          if (idx >= seekTimes.length) {
            finish(null);
            return;
          }
          const t = seekTimes[idx++];
          const onSeeked = () => {
            video.removeEventListener('seeked', onSeeked);
            const frame = captureFrame();
            if (frame) {
              finish(frame);
            } else {
              tryNextSeek();
            }
          };
          video.addEventListener('seeked', onSeeked, { once: true });
          try {
            video.currentTime = t;
          } catch {
            tryNextSeek();
          }
        };

        video.addEventListener(
          'loadeddata',
          () => tryNextSeek(),
          { once: true }
        );
        video.addEventListener('error', () => finish(null), { once: true });
        window.setTimeout(() => {
          if (!settled) {
            const frame = captureFrame();
            finish(frame);
          }
        }, 4000);
      } catch {
        resolve(null);
      }
    });
  }

  private needsGeneratedPoster(video: VideoView): boolean {
    const p = String(video.poster || '');
    if (!p || p === this.placeholderDataUrl) return true;
    const lower = p.toLowerCase();
    return lower.endsWith('.mp4') || lower.endsWith('.mov') || lower.endsWith('.webm');
  }

  /** Generate thumbnails for videos that don't have one */
  private generateThumbnailsForVideos() {
    this.videos.forEach((vid) => {
      if (!vid.src || !this.needsGeneratedPoster(vid)) return;
      this.generateThumbnailFromVideo(vid.src)
        .then((dataUrl) => {
          if (dataUrl) {
            vid.poster = dataUrl;
            this.cdr.detectChanges();
          }
        })
        .catch((err) => {
          console.debug('Thumbnail generation failed for', vid.id, err);
        });
    });
  }

  /** Handle thumbnail image errors */
  onThumbError(ev: Event, video?: VideoView) {
    if (!video?.src) return;
    this.generateThumbnailFromVideo(video.src)
      .then((dataUrl) => {
        if (dataUrl) {
          video.poster = dataUrl;
          const img = ev?.target as HTMLImageElement | null;
          if (img) img.src = dataUrl;
          this.cdr.detectChanges();
          return;
        }
        const img = ev?.target as HTMLImageElement | null;
        if (img) img.src = this.placeholderDataUrl;
        video.poster = this.placeholderDataUrl;
        this.cdr.detectChanges();
      })
      .catch(() => {});
  }

  /** Format seconds as M:SS */
  formatTime(sec: number): string {
    if (!sec || !isFinite(sec)) return '0:00';
    const s = Math.floor(sec % 60).toString().padStart(2, '0');
    const m = Math.floor(sec / 60);
    return `${m}:${s}`;
  }

  /** Format duration as M:SS */
  formatDuration(seconds: number): string {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = Math.floor(seconds % 60);
    return `${minutes}:${remainingSeconds.toString().padStart(2, '0')}`;
  }

  /** Navigate back */
  goBack() {
    this.location.back();
  }

  private async notifyUser(
    message: string,
    title: 'Saved' | 'Deleted' | "Couldn't save" | "Couldn't open" | 'Please check' | 'Notice' = 'Notice'
  ): Promise<void> {
    await this.confirmService.notify(message, title);
  }

  /** Modal-only feedback (no toasts) for Video Memories. */
  private async toast(message: string, color: 'success' | 'warning' | 'danger' | 'primary' = 'primary') {
    const title =
      color === 'danger'
        ? "Couldn't save"
        : color === 'success'
          ? 'Saved'
          : color === 'warning'
            ? 'Please check'
            : 'Notice';
    await this.notifyUser(message, title);
  }
}
