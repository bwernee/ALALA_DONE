/** Per-patient Memory Categories local cache (Firestore is source of truth). */

export const PATIENT_CATEGORIES_KEY_PREFIX = 'alala_custom_categories_v1';

export type StoredPatientCategory = {
  id: string;
  name: string;
  description?: string;
  emoji?: string;
  createdAt: number;
};

export function resolvePatientIdForCategories(): string | null {
  try {
    const pid = localStorage.getItem('selectedPatientId');
    if (pid?.trim()) return pid.trim();
  } catch {
    /* ignore */
  }
  return null;
}

export function getPatientCategoriesStorageKey(patientId?: string | null): string {
  const pid = (patientId ?? resolvePatientIdForCategories())?.trim();
  if (!pid) return PATIENT_CATEGORIES_KEY_PREFIX;
  return `${PATIENT_CATEGORIES_KEY_PREFIX}_${pid}`;
}

export function readPatientCategoriesFromStorage(patientId?: string | null): StoredPatientCategory[] {
  const pid = patientId ?? resolvePatientIdForCategories();
  const key = getPatientCategoriesStorageKey(pid);
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw) as StoredPatientCategory[];
      if (Array.isArray(parsed)) {
        return parsed.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
      }
    }
  } catch {
    /* ignore */
  }

  // One-time migration: legacy key used caregiver uid instead of patient id.
  try {
    const uid = localStorage.getItem('userId');
    if (uid && pid) {
      const legacyKey = `${PATIENT_CATEGORIES_KEY_PREFIX}_${uid}`;
      const legacyRaw = localStorage.getItem(legacyKey);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as StoredPatientCategory[];
        if (Array.isArray(legacy) && legacy.length) {
          localStorage.setItem(key, legacyRaw);
          return legacy.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        }
      }
    }
  } catch {
    /* ignore */
  }

  return [];
}

export function writePatientCategoriesToStorage(
  categories: StoredPatientCategory[],
  patientId?: string | null
): void {
  const sorted = [...categories].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  const key = getPatientCategoriesStorageKey(patientId);
  localStorage.setItem(key, JSON.stringify(sorted));
}

export const CATEGORY_CARDS_KEY_PREFIX = 'alala_cards_';

export function getCategoryCardsStorageKey(categoryId: string): string {
  return `${CATEGORY_CARDS_KEY_PREFIX}${categoryId}`;
}

/** Remove local flashcard cache for a deleted custom category (all legacy key shapes). */
export function removeCategoryCardsFromStorage(categoryId: string): void {
  if (!categoryId?.trim()) return;
  try {
    localStorage.removeItem(getCategoryCardsStorageKey(categoryId));
    const uid = localStorage.getItem('userId');
    if (uid) {
      localStorage.removeItem(`${CATEGORY_CARDS_KEY_PREFIX}${categoryId}_${uid}`);
    }
  } catch {
    /* ignore */
  }
}
