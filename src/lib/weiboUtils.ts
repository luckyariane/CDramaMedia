import JSZip from 'jszip';

export function isSafeHttpUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export function toSafeFirestoreId(raw: string, fallback = 'item'): string {
  const cleaned = raw
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 96);
  return cleaned || fallback;
}

export function clampStr(val: string | undefined | null, maxLen: number): string {
  return String(val ?? '').slice(0, maxLen);
}

export function formatRelativeTime(iso: string): string {
  if (!iso) return 'Not checked yet';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return 'Just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function getProxyImageUrl(
  rawUrl: string,
  options?: { download?: boolean; filename?: string }
): string {
  if (!rawUrl || !isSafeHttpUrl(rawUrl)) return '';
  const params = new URLSearchParams({ url: rawUrl });
  if (options?.download) {
    params.set('download', '1');
  }
  if (options?.filename) {
    params.set('filename', options.filename);
  }
  return `/api/weibo/image?${params.toString()}`;
}

export function buildPhotoFilename(actorName: string, postId: string, index: number): string {
  const cleanActor = actorName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32) || 'actor';
  const cleanPost = postId.replace(/[^a-zA-Z0-9_-]+/g, '').slice(0, 20) || 'post';
  return `${cleanActor}_${cleanPost}_${index + 1}.jpg`;
}

export async function downloadSinglePhoto(photoUrl: string, filename: string): Promise<void> {
  const proxied = getProxyImageUrl(photoUrl, { download: true, filename });
  if (!proxied) {
    throw new Error('Invalid image URL.');
  }
  const res = await fetch(proxied);
  if (!res.ok) {
    throw new Error('Could not download this image right now.');
  }
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

export async function downloadPhotosAsZip(
  items: Array<{ url: string; filename: string }>,
  zipFilename: string
): Promise<{ succeeded: number; failed: number }> {
  const zip = new JSZip();
  let succeeded = 0;
  let failed = 0;

  for (const item of items) {
    try {
      const proxied = getProxyImageUrl(item.url);
      if (!proxied) {
        failed += 1;
        continue;
      }
      const res = await fetch(proxied);
      if (!res.ok) {
        failed += 1;
        continue;
      }
      const blob = await res.blob();
      zip.file(item.filename, blob);
      succeeded += 1;
    } catch {
      failed += 1;
    }
  }

  if (succeeded === 0) {
    throw new Error('None of the selected images could be downloaded.');
  }

  const content = await zip.generateAsync({ type: 'blob' });
  const objectUrl = URL.createObjectURL(content);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = zipFilename.endsWith('.zip') ? zipFilename : `${zipFilename}.zip`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  return { succeeded, failed };
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to execCommand fallback
  }
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    textarea.remove();
    return ok;
  } catch {
    return false;
  }
}

export async function copyImageToClipboard(rawUrl: string): Promise<void> {
  if (
    typeof ClipboardItem === 'undefined' ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== 'function'
  ) {
    throw new Error('Your browser does not support copying images directly.');
  }

  const proxiedUrl = getProxyImageUrl(rawUrl);
  if (!proxiedUrl) {
    throw new Error('Invalid image URL.');
  }

  const buildPngBlob = async (): Promise<Blob> => {
    const res = await fetch(proxiedUrl);
    if (!res.ok) {
      throw new Error('Could not load image for copying.');
    }
    const blob = await res.blob();
    if (blob.type === 'image/png') {
      return blob;
    }
    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Could not decode image.'));
        el.src = objectUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(img, 0, 0);
      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, 'image/png')
      );
      if (!pngBlob) throw new Error('Could not encode PNG.');
      return pngBlob;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  };

  // Passing the Promise keeps Safari/Chrome user-gesture clipboard access alive during fetch
  await navigator.clipboard.write([
    new ClipboardItem({ 'image/png': buildPngBlob() }),
  ]);
}

export function playAlertChime(): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.14);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.35);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.36);
  } catch {
    // Audio playback may be blocked prior to gesture
  }
}

export function sendBrowserNotification(title: string, body: string): void {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
  } catch {
    // Browser notifications unavailable
  }
}

export function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'WL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

export const DISCOVERY_CATEGORIES = [
  'All',
  'C-Drama Leads',
  'Film Actors',
  'Editorial & Fashion',
  'Music & Stage',
  'Official Studios',
] as const;

export const QUICK_DISCOVER_PROMPTS: Array<{
  label: string;
  query: string;
  category: string;
}> = [
  { label: 'Popular C-Drama actors', query: 'popular Chinese drama actors active on Weibo', category: 'C-Drama Leads' },
  { label: 'Award-winning film actors', query: 'top Chinese film actors official Weibo studio pages', category: 'Film Actors' },
  { label: 'Fashion week editorial stars', query: 'Chinese actors fashion magazine photoshoot Weibo', category: 'Editorial & Fashion' },
  { label: 'Actor official studios', query: 'official actor studio Weibo accounts high resolution photos', category: 'Official Studios' },
];
