/** Max serialized image payload for Firestore (aligned with flashcard upload). */
export const MAX_FIREBASE_SRC_BYTES = 1_030_000;

function estimateBase64DataUrlBytes(dataUrl: string): number {
  const comma = dataUrl.indexOf(',');
  if (comma < 0) return Number.MAX_SAFE_INTEGER;
  const b64 = dataUrl.slice(comma + 1).trim();
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

/** Camera picks are often under 1280px but still multi‑MB — always re-encode when large. */
const PROFILE_PREP_REENCODE_BYTES = 280_000;

async function shrinkDataUrl(dataUrl: string, maxDim = 1280, quality = 0.8): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });

  let { width, height } = img;
  const needsReencode =
    width > maxDim ||
    height > maxDim ||
    estimateBase64DataUrlBytes(dataUrl) > PROFILE_PREP_REENCODE_BYTES;
  if (!needsReencode) return dataUrl;

  const ratio = width / height;
  if (width > height) {
    width = maxDim;
    height = Math.round(width / ratio);
  } else {
    height = maxDim;
    width = Math.round(height * ratio);
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, width, height);
  return canvas.toDataURL('image/jpeg', quality) || dataUrl;
}

async function reencodeImageDataUrl(dataUrl: string, maxDim = 1280, quality = 0.8): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const i = new Image();
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = dataUrl;
  });

  let { width, height } = img;
  const ratio = width / height;
  if (width > maxDim || height > maxDim) {
    if (width > height) {
      width = maxDim;
      height = Math.round(width / ratio);
    } else {
      height = maxDim;
      width = Math.round(height * ratio);
    }
  }

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', quality) || dataUrl;
}

async function compressImageForFirebase(dataUrl: string): Promise<string> {
  if (!dataUrl.startsWith('data:image/')) return dataUrl;

  if (estimateBase64DataUrlBytes(dataUrl) <= MAX_FIREBASE_SRC_BYTES) return dataUrl;

  const presets: Array<{ dim: number; q: number }> = [
    { dim: 1280, q: 0.75 },
    { dim: 1024, q: 0.7 },
    { dim: 900, q: 0.65 },
    { dim: 800, q: 0.6 },
    { dim: 720, q: 0.55 },
    { dim: 640, q: 0.5 },
    { dim: 560, q: 0.45 },
    { dim: 480, q: 0.4 },
  ];

  let cur = dataUrl;
  for (const p of presets) {
    cur = await reencodeImageDataUrl(cur, p.dim, p.q);
    if (estimateBase64DataUrlBytes(cur) <= MAX_FIREBASE_SRC_BYTES) return cur;
  }

  return cur;
}

/** Resize and compress a browser data URL for storing in Firestore. */
export async function prepareImageDataUrlForFirebase(rawDataUrl: string): Promise<string> {
  const shrunk = await shrinkDataUrl(rawDataUrl, 1280, 0.8);
  return compressImageForFirebase(shrunk);
}

export function profileImageDataUrlByteSize(dataUrl: string): number {
  return estimateBase64DataUrlBytes(dataUrl);
}
