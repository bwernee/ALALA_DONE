import {
  buildGameCategoryStatsRows,
  filterSessionsForOverallStats,
} from './game-category-stats';
import { sessionTimestampToMillis } from './session-timestamp.util';

/** Same shape as ProgressPage.overallStats (flashcards + Category Match only). */
export function buildOverallStatsFromSessionsForDoc(sessions: any[]): {
  accuracy: number;
  avgTimePerCard: number;
  totalCards: number;
  cardsMistaken: number;
} {
  const defaultStats = { accuracy: 0, avgTimePerCard: 0, totalCards: 0, cardsMistaken: 0 };
  const overallSessions = filterSessionsForOverallStats(sessions || []);
  if (!overallSessions.length) return defaultStats;
  let totalQuestions = 0;
  let totalCorrect = 0;
  let totalTime = 0;
  for (const session of overallSessions) {
    totalQuestions += session.totalQuestions || 0;
    totalCorrect += session.correctAnswers || 0;
    totalTime += session.totalTime || 0;
  }
  const cardsMistaken = Math.max(0, totalQuestions - totalCorrect);
  return {
    accuracy: totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0,
    avgTimePerCard: totalQuestions > 0 ? Math.round(totalTime / totalQuestions) : 0,
    totalCards: totalQuestions,
    cardsMistaken,
  };
}

function sessionMillis(s: any): number {
  const t = s?.timestamp ?? s?.createdAt;
  return sessionTimestampToMillis(t);
}

export function calculateAccuracyOverTimeFromSessions(sessions: any[]): {
  today: number;
  week: number;
  month: number;
  allTime: number;
} {
  const list = sessions || [];
  const now = new Date();
  const todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const todayEnd = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 23, 59, 59, 999);
  const startOfCalendarWeek = (d: Date) => {
    const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
    x.setHours(0, 0, 0, 0);
    x.setDate(x.getDate() - x.getDay());
    return x;
  };
  const weekStart = startOfCalendarWeek(now);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);

  const sessionInRange = (s: any, start: Date, end: Date) => {
    const ms = sessionMillis(s);
    if (!Number.isFinite(ms)) return false;
    const sessionDate = new Date(ms);
    return sessionDate >= start && sessionDate <= end;
  };

  const calculateAccuracy = (filteredSessions: any[]) => {
    if (filteredSessions.length === 0) return 0;
    const totalQuestions = filteredSessions.reduce((sum, s) => sum + (s.totalQuestions || 0), 0);
    const totalCorrect = filteredSessions.reduce((sum, s) => sum + (s.correctAnswers || 0), 0);
    return totalQuestions > 0 ? Math.round((totalCorrect / totalQuestions) * 100) : 0;
  };

  const todaySessions = list.filter((s) => sessionInRange(s, todayStart, todayEnd));
  const weekSessions = list.filter((s) => sessionInRange(s, weekStart, todayEnd));
  const monthSessions = list.filter((s) => sessionInRange(s, monthStart, todayEnd));

  return {
    today: calculateAccuracy(todaySessions),
    week: calculateAccuracy(weekSessions),
    month: calculateAccuracy(monthSessions),
    allTime: calculateAccuracy(list),
  };
}

/** Payload for FirebaseService.updateUserStats — keep in sync with ProgressPage.updateFirebaseStats. */
export function buildStatsPayloadForFirebase(allSessions: any[]): {
  overallStats: ReturnType<typeof buildOverallStatsFromSessionsForDoc>;
  categoryStats: ReturnType<typeof buildGameCategoryStatsRows>;
  recentSessions: any[];
  totalSessions: number;
  accuracyOverTime: ReturnType<typeof calculateAccuracyOverTimeFromSessions>;
} {
  const list = [...(allSessions || [])];
  const sorted = list.sort(
    (a, b) =>
      (Number.isFinite(sessionMillis(b)) ? sessionMillis(b) : 0) -
      (Number.isFinite(sessionMillis(a)) ? sessionMillis(a) : 0)
  );
  const recentPreview = sorted.slice(0, 10);

  return {
    overallStats: buildOverallStatsFromSessionsForDoc(list),
    categoryStats: buildGameCategoryStatsRows(list),
    recentSessions: recentPreview,
    totalSessions: list.length,
    accuracyOverTime: calculateAccuracyOverTimeFromSessions(list),
  };
}
