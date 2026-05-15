import { safeSetLocalStorageItem } from './safe-local-storage.util';

/** Keep flashcard list caches small: never store base64 audio in localStorage. */

export interface FlashcardCacheRow {
  id?: string;
  label?: string;
  image?: string | null;
  audio?: string | null;
  audioPath?: string | null;
  duration?: number;
}

function isInlineDataUrl(v: string | null | undefined): boolean {
  return typeof v === 'string' && v.startsWith('data:');
}

/** Strip huge base64 payloads from cache rows; keep playable URLs only. */
export function toLightweightFlashcardCacheRow<T extends FlashcardCacheRow>(card: T): T {
  const out = { ...card } as T;
  if (isInlineDataUrl(out.audio)) {
    delete (out as FlashcardCacheRow).audio;
  }
  // Keep audioPath even when inline audio is stripped — it points at the filesystem copy.
  if (!(out as FlashcardCacheRow).audioPath && typeof out.audio === 'string') {
    const m = out.audio.match(/(aud_[^/?#]+\.(m4a|mp3|wav|ogg|webm|aac|mp4))/i);
    if (m) (out as FlashcardCacheRow).audioPath = m[1];
  }
  // Never keep inline images in localStorage — they blow the quota quickly.
  if (isInlineDataUrl(out.image)) {
    delete (out as FlashcardCacheRow).image;
  }
  return out;
}

export function trySaveFlashcardListToLocalStorage<T extends FlashcardCacheRow>(
  key: string,
  cards: T[],
  minKeep = 1
): void {
  let copy = cards.map((c) => toLightweightFlashcardCacheRow(c));
  while (copy.length >= minKeep) {
    if (safeSetLocalStorageItem(key, JSON.stringify(copy))) {
      return;
    }
    {
      const remove = Math.min(3, copy.length - minKeep);
      if (remove <= 0) break;
      copy = copy.slice(0, copy.length - remove);
      if (copy.length < minKeep) break;
    }
  }
  const keepNewest =
    copy.length >= minKeep ? copy.slice(0, minKeep) : cards.slice(0, minKeep).map(toLightweightFlashcardCacheRow);
  if (!safeSetLocalStorageItem(key, JSON.stringify(keepNewest))) {
    console.warn('flashcard localStorage cache save failed (quota):', key);
  }
}
