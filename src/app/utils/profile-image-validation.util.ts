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
