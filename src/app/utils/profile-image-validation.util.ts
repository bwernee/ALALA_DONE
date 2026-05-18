/** Caregiver / patient profile photos — strict upload rules. */
export const PROFILE_IMAGE_MAX_BYTES = 5 * 1024 * 1024;

const ALLOWED_MIME = new Set(['image/png', 'image/jpeg', 'image/jpg']);

export function validateProfileImageFile(
  file: File
): { ok: true } | { ok: false; message: string } {
  const type = (file.type || '').toLowerCase().trim();
  if (!ALLOWED_MIME.has(type)) {
    return { ok: false, message: 'Only PNG and JPEG images are allowed.' };
  }
  if (file.size > PROFILE_IMAGE_MAX_BYTES) {
    return { ok: false, message: 'Image must be 5 MB or smaller.' };
  }
  return { ok: true };
}

export function validateProfileImageDataUrl(
  dataUrl: string
): { ok: true } | { ok: false; message: string } {
  const trimmed = (dataUrl || '').trim();
  if (!trimmed.startsWith('data:image/')) {
    return { ok: false, message: 'Only PNG and JPEG images are allowed.' };
  }
  const semi = trimmed.indexOf(';');
  const comma = trimmed.indexOf(',');
  if (semi < 8 || comma < semi) {
    return { ok: false, message: 'Only PNG and JPEG images are allowed.' };
  }
  const mime = trimmed.slice(5, semi).toLowerCase().trim();
  if (!ALLOWED_MIME.has(mime)) {
    return { ok: false, message: 'Only PNG and JPEG images are allowed.' };
  }
  const bytes = estimateDataUrlBytes(trimmed);
  if (bytes > PROFILE_IMAGE_MAX_BYTES) {
    return { ok: false, message: 'Image must be 5 MB or smaller.' };
  }
  return { ok: true };
}

function estimateDataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return Number.MAX_SAFE_INTEGER;
  const b64 = dataUrl.slice(comma + 1).replace(/\s/g, '');
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** Decode base64 in chunks (full-string atob can fail on large camera photos in Android WebView). */
function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/\s/g, '');
  const padding = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const outLen = Math.floor((clean.length * 3) / 4) - padding;
  const out = new Uint8Array(outLen);
  let writeAt = 0;
  const chunkChars = 4 * 32768;
  for (let i = 0; i < clean.length; ) {
    let end = Math.min(i + chunkChars, clean.length);
    const mod = (end - i) % 4;
    if (mod && end < clean.length) end -= mod;
    const slice = clean.slice(i, end);
    const bin = atob(slice);
    for (let j = 0; j < bin.length; j++) out[writeAt++] = bin.charCodeAt(j);
    i = end;
  }
  return out.subarray(0, writeAt);
}

/** Decode a data URL to Blob (more reliable than fetch(dataUrl) on Android WebView). */
export async function dataUrlToBlob(dataUrl: string): Promise<Blob> {
  const trimmed = (dataUrl || '').trim();
  if (!trimmed.startsWith('data:image/')) {
    throw new Error('Invalid image');
  }
  const comma = trimmed.indexOf(',');
  if (comma < 0) throw new Error('Invalid image');
  const header = trimmed.slice(0, comma);
  const mimeMatch = /data:([^;]+)/i.exec(header);
  const mime = (mimeMatch?.[1] || 'image/jpeg').toLowerCase();
  const b64 = trimmed.slice(comma + 1);
  let bytes: Uint8Array;
  try {
    bytes = base64ToUint8Array(b64);
  } catch {
    try {
      const res = await fetch(trimmed);
      const blob = await res.blob();
      if (blob?.size) return blob;
    } catch {
      /* fall through */
    }
    throw new Error('Invalid image');
  }
  const blob = new Blob([bytes], { type: mime });
  if (!blob.size) throw new Error('Invalid image');
  return blob;
}

/** Append cache-buster for remote profile URLs so the avatar refreshes immediately. */
export function profileImageDisplayUrl(url: string, cacheBust?: number): string {
  const u = (url || '').trim();
  if (!u || u.startsWith('data:')) return u;
  if (!cacheBust) return u;
  const sep = u.includes('?') ? '&' : '?';
  return `${u}${sep}v=${cacheBust}`;
}
