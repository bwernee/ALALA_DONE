/** Recover localStorage space so small session keys (e.g. selectedPatientId) can be saved. */

const ALWAYS_KEEP = new Set([
  'userId',
  'selectedPatientId',
  'patientMode',
  'patientOwnerCaregiverId',
  'authToken',
  'refreshToken'
]);

/** Keys/patterns that are safe to drop — they are Firestore-backed caches. */
const HEAVY_KEY_PATTERNS: RegExp[] = [
  /Cards_/i,
  /^alala_cards_/i,
  /^alala_custom_categories/i,
  /photo/i,
  /memories/i,
  /flashcard/i,
  /builtin/i,
  /gameSessions/i,
  /userProgress/i,
  /video/i,
  /progress/i,
  /statistics/i,
  /session/i,
  /cache/i
];

function keySize(key: string): number {
  try {
    return localStorage.getItem(key)?.length ?? 0;
  } catch {
    return 0;
  }
}

function listLocalStorageKeys(): string[] {
  const keys: string[] = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) keys.push(k);
    }
  } catch {
    /* ignore */
  }
  return keys;
}

function isHeavyCacheKey(key: string): boolean {
  if (ALWAYS_KEEP.has(key)) return false;
  return HEAVY_KEY_PATTERNS.some((re) => re.test(key));
}

function trimOversizedPatientDetails(): void {
  try {
    const raw = localStorage.getItem('patientDetails');
    if (!raw || raw.length < 48_000) return;
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const photo = typeof parsed['photo'] === 'string' ? parsed['photo'] : '';
    if (photo.startsWith('data:') || photo.length > 2048) {
      parsed['photo'] = '';
    }
    localStorage.setItem('patientDetails', JSON.stringify(parsed));
  } catch {
    try {
      localStorage.removeItem('patientDetails');
    } catch {
      /* ignore */
    }
  }
}

/**
 * Remove large cached lists so critical session keys fit again.
 * Returns approximate bytes reclaimed (string length sum).
 */
export function reclaimLocalStorageQuota(opts?: { preserveKeys?: string[]; aggressive?: boolean }): number {
  const preserve = new Set([...ALWAYS_KEEP, ...(opts?.preserveKeys || [])]);
  let freed = 0;

  trimOversizedPatientDetails();

  for (const key of listLocalStorageKeys()) {
    if (preserve.has(key)) continue;
    if (isHeavyCacheKey(key)) {
      freed += keySize(key);
      try {
        localStorage.removeItem(key);
      } catch {
        /* ignore */
      }
    }
  }

  if (opts?.aggressive) {
    const remaining = listLocalStorageKeys()
      .filter((k) => !preserve.has(k))
      .map((k) => ({ k, size: keySize(k) }))
      .sort((a, b) => b.size - a.size);

    for (const { k, size } of remaining) {
      if (size < 24_000) continue;
      freed += size;
      try {
        localStorage.removeItem(k);
      } catch {
        /* ignore */
      }
    }
  }

  return freed;
}

/** Set a localStorage entry; frees cache first if quota is exceeded. */
export function safeSetLocalStorageItem(key: string, value: string): boolean {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    const isQuota =
      e instanceof DOMException &&
      (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    if (!isQuota) throw e;
  }

  reclaimLocalStorageQuota({ preserveKeys: [key] });

  try {
    localStorage.setItem(key, value);
    return true;
  } catch (e) {
    const isQuota =
      e instanceof DOMException &&
      (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014);
    if (!isQuota) throw e;
  }

  reclaimLocalStorageQuota({ preserveKeys: [key], aggressive: true });

  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
