import { Component, OnInit } from '@angular/core';
import { FirebaseService } from '../../services/firebase.service';
import { Location } from '@angular/common';
import { getGameSessionListLabel } from '../../utils/session-display.util';
import { normalizeSessionCategory } from '../../utils/game-category-stats';
import { sessionTimestampToMillis } from '../../utils/session-timestamp.util';

@Component({
  selector: 'app-recent-sessions',
  templateUrl: './recent-sessions.page.html',
  styleUrls: ['./recent-sessions.page.scss'],
  standalone: false
})
export class RecentSessionsPage implements OnInit {
  isLoading = false;
  recentSessions: any[] = [];
  selectedSession: any | null = null;
  isSessionModalOpen = false;

  constructor(
    private firebaseService: FirebaseService,
    private location: Location
  ) {}

  async ngOnInit() {
    // Render immediately; load data in background.
    void this.loadRecentSessions();
  }

  async loadRecentSessions() {
    try {
      const sessions = await this.firebaseService.getUserGameSessions();
      this.processRecentSessions(sessions);
    } catch (error) {
      console.error('Error loading recent sessions:', error);

      const pid = localStorage.getItem('selectedPatientId') || localStorage.getItem('userId');
      const uid = localStorage.getItem('userId');
      const keyPatient = pid ? `gameSessions_${pid}` : 'gameSessions';
      const keyLegacy = uid ? `gameSessions:${uid}` : 'gameSessions';
      const sessionsData = localStorage.getItem(keyPatient) || localStorage.getItem(keyLegacy);
      if (sessionsData) {
        const sessions = JSON.parse(sessionsData);
        this.processRecentSessions(sessions);
      }
    }
  }

  /** Denominator for avg time: matched pairs (Memory Flip) or questions/items (other games). */
  private sessionAvgTimeUnitCount(session: any): number {
    const cat = normalizeSessionCategory(session);
    if (cat === 'memory-flip') {
      const mp = Number(session?.matchedPairs ?? session?.correctAnswers ?? 0);
      return Math.max(1, mp > 0 ? mp : 4);
    }
    const tq = Number(session?.totalQuestions ?? 0);
    return Math.max(1, tq);
  }

  processRecentSessions(sessions: any[]) {
    const sortedSessions = (sessions || [])
      .filter((session) =>
        Number.isFinite(sessionTimestampToMillis(session.timestamp ?? session.createdAt))
      )
      .sort(
        (a, b) =>
          sessionTimestampToMillis(b.timestamp ?? b.createdAt) -
          sessionTimestampToMillis(a.timestamp ?? a.createdAt)
      )
      .slice(0, 20);

    this.recentSessions = sortedSessions.map((session) => {
      const totalTimeRaw = Number(session.totalTime || 0);
      const totalTimeSeconds = Number.isFinite(totalTimeRaw) ? Math.max(0, totalTimeRaw) : 0;
      const units = this.sessionAvgTimeUnitCount(session);
      const avgTimePerPairSeconds = units > 0 ? totalTimeSeconds / units : 0;
      const rawTs = session.timestamp ?? session.createdAt;
      const ms = sessionTimestampToMillis(rawTs);

      return {
        ...session,
        date: new Date(ms),
        accuracy: this.calculateSessionAccuracy(session),
        durationSeconds: totalTimeSeconds,
        avgTimePerPairSeconds,
      };
    });
  }

  formatSeconds(seconds: number, decimals: number = 1): string {
    const s = Number(seconds);
    const safe = Number.isFinite(s) ? Math.max(0, s) : 0;
    return `${safe.toFixed(decimals)}s`;
  }

  /** Human-readable game name (Memory recall includes Quick vs Personal). */
  sessionListLabel(session: any): string {
    return getGameSessionListLabel(session);
  }

  openSessionDetails(session: any): void {
    this.selectedSession = session || null;
    this.isSessionModalOpen = true;
  }

  closeSessionDetails(): void {
    this.isSessionModalOpen = false;
    this.selectedSession = null;
  }

  hasSessionItemDetails(session: any): boolean {
    return Array.isArray(session?.items) && session.items.length > 0;
  }

  calculateSessionAccuracy(session: any): number {
    if (!session.totalQuestions || session.totalQuestions === 0) return 0;
    return Math.round(((session.correctAnswers || 0) / session.totalQuestions) * 100);
  }

  getAccuracyClass(accuracy: number): string {
    if (accuracy >= 80) return 'excellent';
    if (accuracy >= 60) return 'good';
    if (accuracy >= 40) return 'fair';
    return 'poor';
  }

  goBack() {
    this.location.back();
  }
}

