/**
 * Normalize session `timestamp` / `createdAt` to epoch ms for sorting and display.
 * Handles ISO strings, epoch seconds/ms, and Firestore Timestamp-shaped objects.
 */
export function sessionTimestampToMillis(ts: any): number {
  if (ts == null) return NaN;
  if (typeof ts === 'number' && !isNaN(ts)) {
    return ts < 1e12 ? ts * 1000 : ts;
  }
  if (typeof ts?.toMillis === 'function') {
    try {
      return ts.toMillis();
    } catch {
      return NaN;
    }
  }
  if (typeof ts?.seconds === 'number') {
    return ts.seconds * 1000 + (typeof ts.nanoseconds === 'number' ? ts.nanoseconds / 1e6 : 0);
  }
  const d = new Date(ts);
  return isNaN(d.getTime()) ? NaN : d.getTime();
}
