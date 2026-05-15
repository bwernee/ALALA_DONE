/** Per-card audio cache (IndexedDB) so playback works after Capacitor URL/session changes. */

const DB_NAME = 'alala_flashcard_audio_v1';
const STORE = 'clips';
const DB_VERSION = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('indexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onerror = () => reject(req.error || new Error('indexedDB open failed'));
    req.onsuccess = () => resolve(req.result);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'cardId' });
      }
    };
  });
}

async function blobToAudioDataUrl(blob: Blob): Promise<string | null> {
  if (!blob.size) return null;
  return new Promise((resolve) => {
    const fr = new FileReader();
    fr.onload = () => {
      const result = fr.result;
      resolve(typeof result === 'string' && result.startsWith('data:audio/') ? result : null);
    };
    fr.onerror = () => resolve(null);
    fr.readAsDataURL(blob);
  });
}

/** Cache playable audio for a card (data URL or blob URL) so playback survives app restarts. */
export async function cacheFlashcardAudioForCard(cardId: string, src: string | null | undefined): Promise<void> {
  if (!cardId || !src) return;
  const trimmed = src.trim();
  if (trimmed.startsWith('data:audio/')) {
    await putFlashcardAudioCache(cardId, trimmed);
    return;
  }
  if (trimmed.startsWith('blob:')) {
    try {
      const blob = await fetch(trimmed).then((r) => r.blob());
      const dataUrl = await blobToAudioDataUrl(blob);
      if (dataUrl) await putFlashcardAudioCache(cardId, dataUrl);
    } catch (e) {
      console.warn('cacheFlashcardAudioForCard blob failed', cardId, e);
    }
  }
}

export async function putFlashcardAudioCache(cardId: string, dataUrl: string): Promise<void> {
  if (!cardId || !dataUrl?.startsWith('data:audio/')) return;
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
      tx.objectStore(STORE).put({ cardId, dataUrl, updatedAt: Date.now() });
    });
  } catch (e) {
    console.warn('putFlashcardAudioCache failed', cardId, e);
  }
}

export async function getFlashcardAudioCache(cardId: string): Promise<string | null> {
  if (!cardId) return null;
  try {
    const db = await openDb();
    return await new Promise<string | null>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readonly');
      tx.oncomplete = () => db.close();
      tx.onerror = () => reject(tx.error);
      const req = tx.objectStore(STORE).get(cardId);
      req.onsuccess = () => {
        const row = req.result as { dataUrl?: string } | undefined;
        resolve(row?.dataUrl && row.dataUrl.startsWith('data:audio/') ? row.dataUrl : null);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    console.warn('getFlashcardAudioCache failed', cardId, e);
    return null;
  }
}
