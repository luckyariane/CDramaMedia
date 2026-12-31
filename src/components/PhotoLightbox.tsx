import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Download, ExternalLink, Link2 } from 'lucide-react';
import type { WeiboPhoto, WeiboPost } from '../types';
import {
  buildPhotoFilename,
  copyTextToClipboard,
  getProxyImageUrl,
  isSafeHttpUrl,
  saveSinglePhoto,
} from '../lib/weiboUtils';

interface PhotoLightboxProps {
  post: WeiboPost;
  initialIndex: number;
  onClose: () => void;
  onIndexChange?: (index: number) => void;
  onToast: (message: string) => void;
}

export function PhotoLightbox({ post, initialIndex, onClose, onIndexChange, onToast }: PhotoLightboxProps) {
  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, post.photos.length - 1)));
  const [saving, setSaving] = useState(false);
  const [loadedUrls, setLoadedUrls] = useState<Set<string>>(() => new Set());
  const [failedUrls, setFailedUrls] = useState<Set<string>>(() => new Set());
  const closedViaPopRef = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const loadedUrlsRef = useRef<Set<string>>(new Set());
  const failedUrlsRef = useRef<Set<string>>(new Set());
  const preloadedImagesRef = useRef<Map<string, HTMLImageElement>>(new Map());
  const initialIndexRef = useRef(index);

  const activePhoto: WeiboPhoto | undefined = post.photos[index];
  const activeLargeSrc = activePhoto ? getProxyImageUrl(activePhoto.largeUrl) : '';
  const activeThumbSrc = activePhoto ? getProxyImageUrl(activePhoto.thumbUrl) : '';
  const activeLoaded = activeLargeSrc ? loadedUrls.has(activeLargeSrc) : false;
  const activeFailed = activeLargeSrc ? failedUrls.has(activeLargeSrc) : false;

  const markLoaded = useCallback((url: string) => {
    if (!url || loadedUrlsRef.current.has(url)) return;
    loadedUrlsRef.current.add(url);
    setLoadedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  const markFailed = useCallback((url: string) => {
    if (!url || failedUrlsRef.current.has(url)) return;
    failedUrlsRef.current.add(url);
    setFailedUrls((prev) => {
      if (prev.has(url)) return prev;
      const next = new Set(prev);
      next.add(url);
      return next;
    });
  }, []);

  // Reset tracking when switching to a different post
  useEffect(() => {
    loadedUrlsRef.current = new Set();
    failedUrlsRef.current = new Set();
    preloadedImagesRef.current = new Map();
    setLoadedUrls(new Set());
    setFailedUrls(new Set());
    initialIndexRef.current = Math.max(0, Math.min(initialIndex, post.photos.length - 1));
  }, [post.postId, initialIndex, post.photos.length]);

  useEffect(() => {
    onIndexChange?.(index);
  }, [index, onIndexChange, post.postId]);

  // Preload all full-res photos in the background, prioritizing adjacent photos first
  useEffect(() => {
    if (post.photos.length <= 1) return;
    let cancelled = false;
    const total = post.photos.length;
    const startIdx = initialIndexRef.current;

    const orderedIndices: number[] = [];
    const seen = new Set<number>([startIdx]);
    for (let step = 1; step < total; step++) {
      const forward = (startIdx + step) % total;
      if (!seen.has(forward)) {
        seen.add(forward);
        orderedIndices.push(forward);
      }
      const backward = (startIdx - step + total) % total;
      if (!seen.has(backward)) {
        seen.add(backward);
        orderedIndices.push(backward);
      }
    }

    const queue = orderedIndices
      .map((i) => post.photos[i]?.largeUrl)
      .filter((u): u is string => Boolean(u))
      .map((u) => getProxyImageUrl(u))
      .filter(
        (url) =>
          !loadedUrlsRef.current.has(url) &&
          !failedUrlsRef.current.has(url) &&
          !preloadedImagesRef.current.has(url)
      );

    if (queue.length === 0) return;

    let cursor = 0;
    const inFlight = new Set<HTMLImageElement>();
    const concurrency = Math.min(3, queue.length);

    const loadOne = (url: string) =>
      new Promise<void>((resolve) => {
        if (cancelled) {
          resolve();
          return;
        }
        const img = new Image();
        img.referrerPolicy = 'no-referrer';
        img.decoding = 'async';
        preloadedImagesRef.current.set(url, img);
        inFlight.add(img);

        const done = (ok: boolean) => {
          inFlight.delete(img);
          if (!cancelled) {
            if (ok) {
              markLoaded(url);
            } else {
              markFailed(url);
              preloadedImagesRef.current.delete(url);
            }
          }
          resolve();
        };

        img.onload = () => {
          if (typeof img.decode === 'function') {
            img.decode().catch(() => {}).finally(() => done(true));
          } else {
            done(true);
          }
        };
        img.onerror = () => done(false);
        img.src = url;
      });

    const worker = async () => {
      while (!cancelled && cursor < queue.length) {
        const nextUrl = queue[cursor++];
        if (!nextUrl || loadedUrlsRef.current.has(nextUrl)) continue;
        await loadOne(nextUrl);
      }
    };

    for (let w = 0; w < concurrency; w++) {
      void worker();
    }

    return () => {
      cancelled = true;
      for (const img of inFlight) {
        img.onload = null;
        img.onerror = null;
        img.src = '';
      }
      inFlight.clear();
    };
  }, [post.postId, post.photos, markLoaded, markFailed]);

  // Push a history entry so phone/browser Back button closes the photo viewer instead of leaving the app
  useEffect(() => {
    let active = true;
    const state = { cdramaLightbox: true };
    try {
      window.history.pushState(state, '');
    } catch {
      // Ignore history restrictions in sandboxed environments
    }

    const handlePopState = () => {
      if (!active) return;
      closedViaPopRef.current = true;
      onCloseRef.current();
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      active = false;
      window.removeEventListener('popstate', handlePopState);
      if (!closedViaPopRef.current) {
        try {
          if ((window.history.state as { cdramaLightbox?: boolean } | null)?.cdramaLightbox) {
            window.history.back();
          }
        } catch {
          // Ignore
        }
      }
    };
  }, []);

  const handleClose = useCallback(() => {
    onCloseRef.current();
  }, []);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') handleClose();
      if (e.key === 'ArrowRight' && post.photos.length > 1) {
        setIndex((prev) => (prev + 1) % post.photos.length);
      }
      if (e.key === 'ArrowLeft' && post.photos.length > 1) {
        setIndex((prev) => (prev - 1 + post.photos.length) % post.photos.length);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [handleClose, post.photos.length]);

  const handleSaveCurrent = async () => {
    if (!activePhoto) return;
    setSaving(true);
    try {
      const filename = buildPhotoFilename(post.actorName, post.postId, index);
      const result = await saveSinglePhoto(activePhoto.largeUrl, filename);
      if (result === 'downloaded') {
        onToast(`Saved ${filename}`);
      } else if (result === 'shared') {
        onToast('Shared photo — choose Save Image or an app.');
      }
    } catch {
      onToast('Could not save this photo. Try opening the source post.');
    } finally {
      setSaving(false);
    }
  };

  const handleCopyCurrent = async () => {
    if (!activePhoto) return;
    const ok = await copyTextToClipboard(activePhoto.largeUrl);
    onToast(ok ? 'Copied direct photo link.' : 'Could not copy link.');
  };

  const handleCopyAll = async () => {
    const urls = post.photos.map((p) => p.largeUrl).filter((u) => isSafeHttpUrl(u));
    if (urls.length === 0) return;
    const ok = await copyTextToClipboard(urls.join('\n'));
    onToast(
      ok
        ? `Copied ${urls.length} direct photo links — ready to paste in Discord.`
        : 'Could not copy links.'
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0E0E10] text-[#F4F4F5] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`${post.actorName} photo viewer`}
    >
      {/* Top Bar with safe-area padding and prominent Back button */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 md:px-5 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 border-b border-white/10 bg-[#141418]">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={handleClose}
            aria-label="Back to feed"
            className="min-h-[44px] px-3.5 py-2 text-sm font-medium bg-white/14 hover:bg-white/24 active:bg-white/30 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>
          <div className="min-w-0">
            <div className="font-display text-base md:text-lg font-semibold truncate">{post.actorName}</div>
            <div className="text-xs text-white/65 flex items-center gap-2 font-mono-tabular">
              <span className="truncate">{post.postedAt}</span>
              <span aria-hidden="true">·</span>
              <span className="whitespace-nowrap">
                {index + 1} / {post.photos.length}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleCopyCurrent()}
            disabled={!activePhoto}
            className="min-h-[40px] px-3 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Link2 className="w-3.5 h-3.5" />
            Copy Link
          </button>
          {post.photos.length > 1 && (
            <button
              type="button"
              onClick={() => void handleCopyAll()}
              className="min-h-[40px] px-3 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Link2 className="w-3.5 h-3.5" />
              Copy All ({post.photos.length})
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleSaveCurrent()}
            disabled={saving || !activePhoto}
            className="min-h-[40px] px-3.5 py-2 text-xs font-medium bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {saving ? 'Saving...' : 'Save Photo'}
          </button>
        </div>
      </div>

      {/* Main Image Viewport */}
      <div className="flex-1 relative flex items-center justify-center p-3 md:p-8 min-h-0">
        {post.photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev - 1 + post.photos.length) % post.photos.length)}
            aria-label="Previous photo"
            className="absolute left-2.5 md:left-6 z-10 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {activePhoto && !activeFailed ? (
          <div className="relative w-full h-full flex items-center justify-center">
            {!activeLoaded && activeThumbSrc && (
              <img
                key={`thumb-${activeThumbSrc}`}
                src={activeThumbSrc}
                alt=""
                aria-hidden="true"
                referrerPolicy="no-referrer"
                decoding="async"
                className="max-h-full max-w-full object-contain rounded-lg opacity-85"
              />
            )}
            <img
              key={activeLargeSrc}
              src={activeLargeSrc}
              alt={`${post.actorName} Weibo photo ${index + 1}`}
              referrerPolicy="no-referrer"
              decoding="async"
              onLoad={() => markLoaded(activeLargeSrc)}
              onError={() => markFailed(activeLargeSrc)}
              className={`max-h-full max-w-full object-contain rounded-lg transition-opacity duration-150 ${
                activeLoaded ? 'opacity-100' : 'opacity-0 absolute inset-0 m-auto'
              }`}
            />
          </div>
        ) : (
          <div className="max-w-sm w-full aspect-[4/3] rounded-xl border border-white/15 bg-white/5 flex flex-col items-center justify-center p-6 text-center gap-3">
            <p className="text-sm text-white/80">
              Preview unavailable through the proxy right now.
            </p>
            {isSafeHttpUrl(post.postUrl) && (
              <a
                href={post.postUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-white underline underline-offset-4 flex items-center gap-1"
              >
                Open original post on Weibo
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            )}
          </div>
        )}

        {post.photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev + 1) % post.photos.length)}
            aria-label="Next photo"
            className="absolute right-2.5 md:right-6 z-10 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-full bg-black/55 hover:bg-black/80 text-white transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Caption & Thumbnail Strip */}
      <div className="border-t border-white/10 px-4 md:px-5 pt-3.5 pb-[max(1rem,env(safe-area-inset-bottom))] space-y-3 bg-[#141418]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5 max-w-5xl mx-auto">
          <div className="space-y-1 min-w-0 max-w-3xl">
            <p className="text-sm text-white/85 line-clamp-2 leading-relaxed">
              {post.text}
            </p>
            <p className="text-[11px] text-white/50">
              Press and hold or tap the photo to copy · Tap Save Photo to share or save to Photos
            </p>
          </div>
          {isSafeHttpUrl(post.postUrl) && (
            <a
              href={post.postUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-xs font-medium text-white/85 hover:text-white underline underline-offset-4 flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              Source post
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}
        </div>

        {post.photos.length > 1 && (
          <div className="flex items-center justify-center gap-2 overflow-x-auto pb-1">
            {post.photos.map((photo, idx) => (
              <button
                key={photo.id}
                type="button"
                onClick={() => setIndex(idx)}
                className={`w-12 h-12 rounded-md overflow-hidden shrink-0 transition-opacity cursor-pointer ${
                  idx === index ? 'ring-2 ring-[#DC2626] opacity-100' : 'opacity-50 hover:opacity-85'
                }`}
              >
                <img
                  src={getProxyImageUrl(photo.thumbUrl)}
                  alt={`Thumbnail ${idx + 1}`}
                  referrerPolicy="no-referrer"
                  loading="eager"
                  decoding="async"
                  className="w-full h-full object-cover"
                />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
