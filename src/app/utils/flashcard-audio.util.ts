import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { getFlashcardAudioCache } from './flashcard-audio-cache';

/** Plain filesystem filename saved as audioPath (e.g. aud_123.m4a). */
export function isFlashcardAudioFilename(src: string): boolean {
  return /^aud_[^/?#]+\.(m4a|mp3|wav|ogg|webm|aac|mp4)$/i.test((src || '').trim());
}

/** Whether a stored flashcard audio reference might be playable. */
export function isValidFlashcardAudioSource(src: string): boolean {
  if (!src) return false;
  if (isFlashcardAudioFilename(src)) return true;
  if (src.startsWith('data:audio/')) return true;
  if (src.startsWith('blob:')) return true;
  if (/^https?:\/\//i.test(src)) return true;
  if (src.startsWith('file://')) return true;
  if (/capacitor:|_capacitor_file_/i.test(src)) return true;
  return false;
}

function extToMime(ext: string): string {
  switch ((ext || '').toLowerCase()) {
    case 'wav':
      return 'audio/wav';
    case 'ogg':
      return 'audio/ogg';
    case 'webm':
      return 'audio/webm';
    case 'mp3':
      return 'audio/mpeg';
    case 'aac':
      return 'audio/aac';
    case 'mp4':
    case 'm4a':
    default:
      return 'audio/mp4';
  }
}

function base64ToBlob(b64: string, mime: string): Blob {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Blob([bytes], { type: mime });
}

/** Pull `aud_*.m4a` filename from a capacitor/webview URL or plain path. */
export function extractFlashcardAudioFilename(src: string): string | null {
  const decoded = (() => {
    try {
      return decodeURIComponent(src);
    } catch {
      return src;
    }
  })();
  const m = decoded.match(/(aud_[^/?#]+\.(m4a|mp3|wav|ogg|webm|aac|mp4))(?:\?|#|$)/i);
  if (m) return m[1];
  const plain = decoded.replace(/^.*[/\\]/, '');
  if (/^aud_.+\.(m4a|mp3|wav|ogg|webm|aac|mp4)$/i.test(plain)) return plain;
  return null;
}

async function readAudioBlobFromFilesystem(filename: string): Promise<string | null> {
  if (!Capacitor.isPluginAvailable('Filesystem')) return null;
  try {
    const read = await Filesystem.readFile({ path: filename, directory: Directory.Data });
    const data = typeof read.data === 'string' ? read.data : '';
    if (!data) return null;
    const ext = filename.split('.').pop() || 'm4a';
    return URL.createObjectURL(base64ToBlob(data, extToMime(ext)));
  } catch (e) {
    console.warn('readAudioBlobFromFilesystem failed:', filename, e);
    return null;
  }
}

async function readAudioViaFilesystemUri(filename: string): Promise<string | null> {
  if (!Capacitor.isPluginAvailable('Filesystem')) return null;
  try {
    const { uri } = await Filesystem.getUri({ path: filename, directory: Directory.Data });
    const webSrc = Capacitor.convertFileSrc(uri);
    return (await tryFetchAsBlobUrl(webSrc)) || webSrc;
  } catch (e) {
    console.warn('readAudioViaFilesystemUri failed:', filename, e);
    return null;
  }
}

async function tryFetchAsBlobUrl(src: string): Promise<string | null> {
  try {
    const res = await fetch(src);
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob.size) return null;
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}

/**
 * Resolve stored flashcard audio (data URL, capacitor URL, or filesystem path)
 * to a URL the HTMLAudioElement can play in the current session.
 */
async function resolveFromFilesystemKey(filename: string): Promise<string | null> {
  const key = filename.trim();
  if (!key) return null;
  const fromFs = await readAudioBlobFromFilesystem(key);
  if (fromFs) return fromFs;
  return readAudioViaFilesystemUri(key);
}

export async function resolveFlashcardAudioUrl(
  src: string | null | undefined,
  audioPath?: string | null,
  cardId?: string | null
): Promise<string | null> {
  if (cardId) {
    const cached = await getFlashcardAudioCache(cardId);
    if (cached) return cached;
  }

  let pathKey = (audioPath || '').trim();
  if (!pathKey && typeof src === 'string' && isFlashcardAudioFilename(src.trim())) {
    pathKey = src.trim();
  }
  if (pathKey) {
    const fromPath = await resolveFromFilesystemKey(pathKey);
    if (fromPath) return fromPath;
  }

  if (!src || typeof src !== 'string') return null;
  const trimmed = src.trim();
  if (!trimmed) return null;

  if (isFlashcardAudioFilename(trimmed)) {
    const fromPlain = await resolveFromFilesystemKey(trimmed);
    if (fromPlain) return fromPlain;
    return null;
  }

  if (trimmed.startsWith('data:audio/') || trimmed.startsWith('blob:')) {
    return trimmed;
  }

  if (!isValidFlashcardAudioSource(trimmed)) {
    console.warn('resolveFlashcardAudioUrl: unsupported format', trimmed.substring(0, 80));
    return null;
  }

  const filename = pathKey || extractFlashcardAudioFilename(trimmed);
  if (filename) {
    const fromFile = await resolveFromFilesystemKey(filename);
    if (fromFile) return fromFile;
  }

  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('file://') || /^capacitor:/i.test(trimmed)) {
    const blobUrl = await tryFetchAsBlobUrl(trimmed);
    if (blobUrl) return blobUrl;
    if (filename) {
      const fromUri = await readAudioViaFilesystemUri(filename);
      if (fromUri) return fromUri;
    }
    return trimmed;
  }

  return trimmed;
}

export function revokeFlashcardAudioBlobUrl(url: string | null | undefined): void {
  if (url && url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* noop */
    }
  }
}

/** Apply crossOrigin only when needed (remote http(s), not local/capacitor). */
export function applyFlashcardAudioElementSrc(audio: HTMLAudioElement, src: string): void {
  audio.removeAttribute('crossorigin');
  if (/^https?:\/\//i.test(src) && !src.includes('_capacitor_file_') && !src.startsWith('blob:')) {
    audio.crossOrigin = 'anonymous';
  }
  audio.src = src;
}
