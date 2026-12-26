import { useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Download, ExternalLink, FolderDown, X } from 'lucide-react';
import type { WeiboPhoto, WeiboPost } from '../types';
import {
  buildPhotoFilename,
  downloadPhotosAsZip,
  downloadSinglePhoto,
  getProxyImageUrl,
  isSafeHttpUrl,
} from '../lib/weiboUtils';

interface PhotoLightboxProps {
  post: WeiboPost;
  initialIndex: number;
  onClose: () => void;
  onToast: (message: string) => void;
}

export function PhotoLightbox({ post, initialIndex, onClose, onToast }: PhotoLightboxProps) {
  const [index, setIndex] = useState(Math.max(0, Math.min(initialIndex, post.photos.length - 1)));
  const [downloading, setDownloading] = useState(false);
  const [zipping, setZipping] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);

  const activePhoto: WeiboPhoto | undefined = post.photos[index];

  useEffect(() => {
    setImgFailed(false);
  }, [index, post.postId]);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight' && post.photos.length > 1) {
        setIndex((prev) => (prev + 1) % post.photos.length);
      }
      if (e.key === 'ArrowLeft' && post.photos.length > 1) {
        setIndex((prev) => (prev - 1 + post.photos.length) % post.photos.length);
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [onClose, post.photos.length]);

  const handleDownloadCurrent = async () => {
    if (!activePhoto) return;
    setDownloading(true);
    try {
      const filename = buildPhotoFilename(post.actorName, post.postId, index);
      await downloadSinglePhoto(activePhoto.largeUrl, filename);
      onToast(`Saved ${filename}`);
    } catch {
      onToast('Could not download this photo. Try opening the source post.');
    } finally {
      setDownloading(false);
    }
  };

  const handleDownloadAll = async () => {
    setZipping(true);
    try {
      const items = post.photos.map((p, i) => ({
        url: p.largeUrl,
        filename: buildPhotoFilename(post.actorName, post.postId, i),
      }));
      const zipName = `${post.actorName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${post.postId}.zip`;
      const result = await downloadPhotosAsZip(items, zipName);
      onToast(
        result.failed > 0
          ? `Downloaded ${result.succeeded} photos (${result.failed} skipped).`
          : `Downloaded all ${result.succeeded} photos as ZIP.`
      );
    } catch {
      onToast('Batch download failed. Try saving individual photos.');
    } finally {
      setZipping(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#18181B]/95 text-[#FAFAF9] flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label={`${post.actorName} photo viewer`}
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-4 px-5 py-4 border-b border-white/10">
        <div className="min-w-0">
          <div className="font-display text-lg font-semibold truncate">{post.actorName}</div>
          <div className="text-xs text-white/65 flex items-center gap-2 font-mono-tabular">
            <span>{post.postedAt}</span>
            <span aria-hidden="true">·</span>
            <span>
              Photo {index + 1} of {post.photos.length}
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {post.photos.length > 1 && (
            <button
              type="button"
              onClick={handleDownloadAll}
              disabled={zipping}
              className="px-3 py-2 text-xs font-medium bg-white/10 hover:bg-white/20 text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
            >
              <FolderDown className="w-3.5 h-3.5" />
              {zipping ? 'Bundling...' : `Download Set (${post.photos.length})`}
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCurrent}
            disabled={downloading || !activePhoto}
            className="px-3.5 py-2 text-xs font-medium bg-[#C81E1E] hover:bg-[#A81818] text-white rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Download className="w-3.5 h-3.5" />
            {downloading ? 'Saving...' : 'Download Photo'}
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close viewer"
            className="p-2 rounded-lg text-white/75 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Image Viewport */}
      <div className="flex-1 relative flex items-center justify-center p-4 md:p-8 min-h-0">
        {post.photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((prev) => (prev - 1 + post.photos.length) % post.photos.length)}
            aria-label="Previous photo"
            className="absolute left-3 md:left-6 z-10 p-3 rounded-full bg-black/45 hover:bg-black/70 text-white transition-colors cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {activePhoto && !imgFailed ? (
          <img
            src={getProxyImageUrl(activePhoto.largeUrl)}
            alt={`${post.actorName} Weibo photo ${index + 1}`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="max-h-full max-w-full object-contain rounded-lg select-none"
          />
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
            className="absolute right-3 md:right-6 z-10 p-3 rounded-full bg-black/45 hover:bg-black/70 text-white transition-colors cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}
      </div>

      {/* Caption & Thumbnail Strip */}
      <div className="border-t border-white/10 px-5 py-4 space-y-3 bg-[#18181B]">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 max-w-5xl mx-auto">
          <p className="text-sm text-white/80 line-clamp-2 max-w-3xl leading-relaxed">
            {post.text}
          </p>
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
                  idx === index ? 'ring-2 ring-[#C81E1E] opacity-100' : 'opacity-45 hover:opacity-80'
                }`}
              >
                <img
                  src={getProxyImageUrl(photo.thumbUrl)}
                  alt={`Thumbnail ${idx + 1}`}
                  referrerPolicy="no-referrer"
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
