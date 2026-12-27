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

export function parsePostTimestamp(postedAt: string | undefined | null): number {
  if (!postedAt) return 0;
  const trimmed = postedAt.trim();
  if (!trimmed) return 0;
  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) return parsed;
  // Handle "YYYY-MM" fallback strings
  const ymMatch = trimmed.match(/^(\d{4})-(\d{1,2})$/);
  if (ymMatch) {
    const dt = new Date(Number(ymMatch[1]), Number(ymMatch[2]) - 1, 1);
    return Number.isNaN(dt.getTime()) ? 0 : dt.getTime();
  }
  return 0;
}

export function comparePostsByDate(
  a: { postedAt: string; postId: string },
  b: { postedAt: string; postId: string },
  direction: 'desc' | 'asc' = 'desc'
): number {
  const timeA = parsePostTimestamp(a.postedAt);
  const timeB = parsePostTimestamp(b.postedAt);
  const mult = direction === 'desc' ? -1 : 1;

  if (timeA !== timeB) {
    if (timeA === 0) return 1; // Undated items stay at the bottom
    if (timeB === 0) return -1;
    return (timeA - timeB) * mult;
  }

  // Same date (or both undated): use numeric Weibo post IDs (monotonically increasing with time)
  const aIsNum = /^\d+$/.test(a.postId);
  const bIsNum = /^\d+$/.test(b.postId);
  if (aIsNum && bIsNum) {
    try {
      const idA = BigInt(a.postId);
      const idB = BigInt(b.postId);
      if (idA !== idB) return idA > idB ? mult : -mult;
    } catch {
      // Fall through to string compare
    }
  }
  return a.postId.localeCompare(b.postId) * mult;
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

export async function saveSinglePhoto(
  photoUrl: string,
  filename: string
): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const proxied = getProxyImageUrl(photoUrl, { download: true, filename });
  if (!proxied) {
    throw new Error('Invalid image URL.');
  }
  const res = await fetch(proxied);
  if (!res.ok) {
    throw new Error('Could not save this image right now.');
  }
  const blob = await res.blob();
  const mimeType = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';

  if (typeof File !== 'undefined' && typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    const file = new File([blob], filename, { type: mimeType });
    const canShareFiles =
      typeof navigator.canShare === 'function' ? navigator.canShare({ files: [file] }) : false;
    if (canShareFiles) {
      try {
        await navigator.share({ files: [file] });
        return 'shared';
      } catch (err) {
        if ((err as { name?: string })?.name === 'AbortError') {
          return 'cancelled';
        }
        // Fall through to direct download on unexpected share errors
      }
    }
  }

  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  return 'downloaded';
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

export function hasChineseText(text: string | undefined | null): boolean {
  if (!text) return false;
  return /[\u3400-\u9fff]/.test(text);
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
  'Official Shows',
  'Official Studios',
  'Film Actors',
  'Editorial & Fashion',
  'Music & Stage',
] as const;

export const QUICK_DISCOVER_PROMPTS: Array<{
  label: string;
  query: string;
  category: string;
}> = [
  { label: 'Popular C-Drama actors', query: 'popular Chinese drama actors active on Weibo', category: 'C-Drama Leads' },
  { label: 'Official drama pages', query: 'official Chinese drama show Weibo accounts', category: 'Official Shows' },
  { label: 'Actor official studios', query: 'official actor studio Weibo accounts high resolution photos', category: 'Official Studios' },
  { label: 'Fashion week editorial stars', query: 'Chinese actors fashion magazine photoshoot Weibo', category: 'Editorial & Fashion' },
];
