import { useMemo, useState } from 'react';
import { Download, ExternalLink, Link2, Plus, RefreshCw } from 'lucide-react';
import type { PhotoAlert, TrackedActor, WeiboPost } from '../types';
import {
  buildPhotoFilename,
  copyTextToClipboard,
  formatRelativeTime,
  getProxyImageUrl,
  isSafeHttpUrl,
  saveSinglePhoto,
} from '../lib/weiboUtils';

const HERO_STUDIO_URL = '/src/assets/images/hero_editorial_studio_1798305249843.jpg';

interface FeedViewProps {
  actors: TrackedActor[];
  posts: WeiboPost[];
  alerts: PhotoAlert[];
  lastGlobalCheck: string;
  checkingAll: boolean;
  filterMode?: 'all' | 'new' | 'photos';
  selectedActorId?: string;
  onFilterModeChange?: (mode: 'all' | 'new' | 'photos') => void;
  onSelectedActorIdChange?: (actorId: string) => void;
  onAddByInput: (input: string) => Promise<void>;
  onOpenLightbox: (post: WeiboPost, photoIndex: number) => void;
  onGoToDiscover: () => void;
  onCheckAll: () => void;
  onToast: (msg: string) => void;
}

export function FeedView({
  actors,
  posts,
  alerts,
  lastGlobalCheck,
  checkingAll,
  filterMode: controlledFilterMode,
  selectedActorId: controlledActorId,
  onFilterModeChange,
  onSelectedActorIdChange,
  onAddByInput,
  onOpenLightbox,
  onGoToDiscover,
  onCheckAll,
  onToast,
}: FeedViewProps) {
  const [urlInput, setUrlInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [internalFilterMode, setInternalFilterMode] = useState<'all' | 'new' | 'photos'>('all');
  const [internalActorId, setInternalActorId] = useState<string>('all');
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());

  const filterMode = controlledFilterMode ?? internalFilterMode;
  const setFilterMode = onFilterModeChange ?? setInternalFilterMode;
  const selectedActorId = controlledActorId ?? internalActorId;
  const setSelectedActorId = onSelectedActorIdChange ?? setInternalActorId;

  const totalPhotos = useMemo(
    () => posts.reduce((acc, p) => acc + p.photos.length, 0),
    [posts]
  );
  const unreadAlerts = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts]
  );

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (selectedActorId !== 'all' && p.actorId !== selectedActorId) return false;
      if (filterMode === 'new' && !p.isNew) return false;
      if (filterMode === 'photos' && p.photos.length === 0) return false;
      return true;
    });
  }, [posts, selectedActorId, filterMode]);

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim() || submitting) return;
    setSubmitting(true);
    try {
      await onAddByInput(urlInput.trim());
      setUrlInput('');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSingleSave = async (
    e: React.MouseEvent,
    post: WeiboPost,
    idx: number,
    url: string
  ) => {
    e.stopPropagation();
    try {
      const filename = buildPhotoFilename(post.actorName, post.postId, idx);
      const result = await saveSinglePhoto(url, filename);
      if (result === 'downloaded') {
        onToast(`Saved ${filename}`);
      } else if (result === 'shared') {
        onToast('Shared photo — choose Save Image or an app.');
      }
    } catch {
      onToast('Could not save this photo.');
    }
  };

  const handleCopyPostLinks = async (post: WeiboPost) => {
    const urls =
      post.photos.length > 0
        ? post.photos.map((p) => p.largeUrl).filter((u) => isSafeHttpUrl(u))
        : isSafeHttpUrl(post.postUrl)
        ? [post.postUrl]
        : [];
    if (urls.length === 0) {
      onToast('No direct links available to copy.');
      return;
    }
    const ok = await copyTextToClipboard(urls.join('\n'));
    onToast(
      ok
        ? urls.length === 1
          ? 'Copied link — ready to paste in Discord.'
          : `Copied ${urls.length} direct photo links — ready to paste in Discord.`
        : 'Could not copy links to clipboard.'
    );
  };

  const handleCopySingleLink = async (e: React.MouseEvent, url: string) => {
    e.stopPropagation();
    const ok = await copyTextToClipboard(url);
    onToast(ok ? 'Copied direct photo link.' : 'Could not copy link.');
  };

  // Empty Onboarding State: Editorial Split Hero
  if (actors.length === 0) {
    return (
      <div className="space-y-10">
        <section className="grid lg:grid-cols-12 gap-8 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-between gap-8 py-2">
            <div className="space-y-5">
              <p className="text-xs font-medium text-[#8E8E98] tracking-wide">
                Account-free public Weibo monitoring
              </p>
              <h1 className="font-display text-[clamp(2.25rem,4vw,3.5rem)] leading-[1.08] font-semibold tracking-tight text-balance text-[#F4F4F5]">
                Follow actor photos without a Weibo login
              </h1>
              <p className="text-[15px] text-[#A1A1AA] leading-relaxed max-w-xl">
                Paste any public Weibo profile link or discover popular actors to track new photo shoots, receive alerts when fresh posts appear, and save or share individual photos directly.
              </p>
            </div>

            <div className="space-y-4">
              <form onSubmit={handleQuickAdd} className="flex flex-col sm:flex-row gap-2.5">
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Paste weibo.com/u/... URL, UID, or actor name"
                  className="flex-1 min-w-0 px-4 py-3 text-sm bg-[#1A1A1E] text-[#F4F4F5] placeholder-[#71717A] border border-[#2C2C33] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#DC2626]/30 focus:border-[#DC2626]"
                />
                <button
                  type="submit"
                  disabled={submitting || !urlInput.trim()}
                  className="px-5 py-3 text-sm font-medium bg-[#DC2626] hover:bg-[#B91C1C] text-white rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? 'Checking...' : 'Track & Check'}
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-4 text-xs text-[#A1A1AA]">
                <button
                  type="button"
                  onClick={onGoToDiscover}
                  className="font-medium text-[#F4F4F5] underline underline-offset-4 hover:text-[#EF4444] cursor-pointer"
                >
                  Browse popular actors instead
                </button>
                <span aria-hidden="true">·</span>
                <span>Supports direct links, numeric UIDs, and name search</span>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 rounded-2xl overflow-hidden border border-[#2C2C33] bg-[#1A1A1E] min-h-[300px]">
            <img
              src={HERO_STUDIO_URL}
              alt="Minimalist 35mm camera and contact sheet prints on warm travertine stone"
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover"
            />
          </div>
        </section>

        {/* 3-Step Workflow Strip below Hero Split */}
        <section className="grid md:grid-cols-3 gap-6 pt-6 border-t border-[#2C2C33]">
          <div className="space-y-1.5">
            <div className="text-xs font-mono-tabular text-[#8E8E98]">01. Track or discover</div>
            <h2 className="font-display text-lg font-semibold text-[#F4F4F5]">No account required</h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              Add a direct Weibo URL or find actors by name, drama title, or official studio page.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-mono-tabular text-[#8E8E98]">02. New photo alerts</div>
            <h2 className="font-display text-lg font-semibold text-[#F4F4F5]">Instant change checks</h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              Compare every check against previously seen posts and trigger in-app or browser notifications.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-mono-tabular text-[#8E8E98]">03. Direct saving &amp; links</div>
            <h2 className="font-display text-lg font-semibold text-[#F4F4F5]">Single photos, no ZIPs</h2>
            <p className="text-sm text-[#A1A1AA] leading-relaxed">
              Preview direct Weibo photos full-screen, save or share individual frames to Photos, or copy links for Discord.
            </p>
          </div>
        </section>
      </div>
    );
  }

  // Populated Feed View
  return (
    <div className="space-y-7">
      {/* Compact Command Strip */}
      <form
        onSubmit={handleQuickAdd}
        className="flex flex-col sm:flex-row gap-2.5 bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-3"
      >
        <input
          type="text"
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="Add another actor: paste weibo.com/u/... URL, UID, or name"
          className="flex-1 min-w-0 px-3.5 py-2 text-sm bg-transparent text-[#F4F4F5] placeholder-[#71717A] focus:outline-none"
        />
        <button
          type="submit"
          disabled={submitting || !urlInput.trim()}
          className="px-4 py-2 text-sm font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
        >
          <Plus className="w-4 h-4" />
          {submitting ? 'Checking...' : 'Add & Check'}
        </button>
      </form>

      {/* 4-Column Unboxed Summary Metrics */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-[#2C2C33] pb-6">
        <div className="space-y-1">
          <div className="text-xs text-[#8E8E98]">Tracked accounts</div>
          <div className="font-display text-3xl font-semibold font-mono-tabular text-[#F4F4F5]">
            {actors.length}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-[#8E8E98]">Photos captured</div>
          <div className="font-display text-3xl font-semibold font-mono-tabular text-[#F4F4F5]">
            {totalPhotos}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-[#8E8E98]">Unread alerts</div>
          <div className={`font-display text-3xl font-semibold font-mono-tabular ${unreadAlerts > 0 ? 'text-[#EF4444]' : 'text-[#F4F4F5]'}`}>
            {unreadAlerts}
          </div>
        </div>
        <div className="space-y-1">
          <div className="text-xs text-[#8E8E98]">Last check</div>
          <div className="font-display text-xl font-semibold leading-9 truncate text-[#F4F4F5]">
            {lastGlobalCheck ? formatRelativeTime(lastGlobalCheck) : 'Ready'}
          </div>
        </div>
      </section>

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#1A1A1E] border border-[#2C2C33] rounded-lg">
          {([
            { id: 'all', label: 'All updates' },
            { id: 'new', label: 'New only' },
            { id: 'photos', label: 'With photos' },
          ] as const).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilterMode(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                filterMode === tab.id
                  ? 'bg-[#2C2C33] text-[#F4F4F5]'
                  : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-3">
          <select
            value={selectedActorId}
            onChange={(e) => setSelectedActorId(e.target.value)}
            aria-label="Filter by actor"
            className="px-3 py-1.5 text-xs font-medium bg-[#1A1A1E] border border-[#2C2C33] rounded-lg text-[#F4F4F5] focus:outline-none cursor-pointer"
          >
            <option value="all">All actors</option>
            {actors.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={onCheckAll}
            disabled={checkingAll}
            className="px-3 py-1.5 text-xs font-medium bg-[#1A1A1E] border border-[#2C2C33] hover:bg-[#232328] text-[#F4F4F5] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Updates & Photo Gallery */}
      {filteredPosts.length === 0 ? (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-10 text-center space-y-2">
          <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">No matching posts yet</h2>
          <p className="text-sm text-[#A1A1AA]">
            Try switching filters or run a check to pull the latest public updates.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {filteredPosts.map((post) => {
            const actorRecord = post.actorId
              ? actors.find((a) => a.id === post.actorId)
              : undefined;
            const displayName = actorRecord?.name || post.actorName;
            const showOriginalZh =
              actorRecord?.chineseName && actorRecord.chineseName !== displayName;
            return (
            <article
              key={`${post.actorId || post.actorName}_${post.postId}`}
              id={`feed-post-${post.actorId || 'local'}-${post.postId}`}
              className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-5 md:p-6 space-y-4 scroll-mt-28"
            >
              {/* Post Header */}
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#8E8E98]">
                    <span className="font-display text-lg font-semibold text-[#F4F4F5]">
                      {displayName}
                    </span>
                    {showOriginalZh && (
                      <span className="text-xs text-[#8E8E98]">
                        {actorRecord.chineseName}
                      </span>
                    )}
                    {post.isNew && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#EF4444]">New</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">{post.postedAt}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {post.sourceMode === 'direct' ? 'Direct Weibo feed' : 'Public web index'}
                    </span>
                  </div>
                  <p className="text-sm text-[#A1A1AA] leading-relaxed max-w-3xl">
                    {post.text}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {(post.photos.length > 0 || isSafeHttpUrl(post.postUrl)) && (
                    <button
                      type="button"
                      onClick={() => void handleCopyPostLinks(post)}
                      className="px-3 py-1.5 text-xs font-medium text-[#F4F4F5] bg-[#232328] hover:bg-[#2C2C33] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {post.photos.length > 1 ? `Copy Links (${post.photos.length})` : 'Copy Link'}
                    </button>
                  )}
                  {isSafeHttpUrl(post.postUrl) && (
                    <a
                      href={post.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#2C2C33] hover:bg-[#232328] rounded-lg flex items-center gap-1 whitespace-nowrap"
                    >
                      {post.sourceMode === 'direct' ? 'Open post' : 'View source'}
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                </div>
              </div>

              {/* Photo Grid (for Direct Weibo Feed photos) */}
              {post.photos.length > 0 ? (
                <div
                  className={`grid gap-2.5 ${
                    post.photos.length === 1
                      ? 'grid-cols-1 max-w-md'
                      : post.photos.length === 2
                      ? 'grid-cols-2 max-w-2xl'
                      : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4'
                  }`}
                >
                  {post.photos.map((photo, idx) => {
                    const failed = failedImages.has(photo.id);
                    return (
                      <div
                        key={photo.id}
                        onClick={() => onOpenLightbox(post, idx)}
                        className="group relative aspect-[4/5] rounded-lg overflow-hidden bg-[#232328] cursor-pointer"
                      >
                        {!failed ? (
                          <img
                            src={getProxyImageUrl(photo.thumbUrl)}
                            alt={`${post.actorName} photo ${idx + 1}`}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            decoding="async"
                            onError={() =>
                              setFailedImages((prev) => new Set(prev).add(photo.id))
                            }
                            className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                          />
                        ) : (
                          <div className="w-full h-full flex flex-col items-center justify-center p-3 text-center text-xs text-[#8E8E98]">
                            <span>Photo {idx + 1}</span>
                            <span className="mt-1 underline">Open source</span>
                          </div>
                        )}
                        <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-2.5">
                          <span className="text-[11px] font-mono-tabular text-white">
                            {idx + 1}/{post.photos.length}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => void handleCopySingleLink(e, photo.largeUrl)}
                              title="Copy direct photo link"
                              className="p-1.5 rounded-md bg-black/75 hover:bg-black text-white cursor-pointer"
                            >
                              <Link2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => void handleSingleSave(e, post, idx, photo.largeUrl)}
                              title="Save photo"
                              className="p-1.5 rounded-md bg-black/75 hover:bg-black text-white cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-[#8E8E98] pt-3 border-t border-[#222228] flex flex-wrap items-center justify-between gap-2">
                  <span>
                    Indexed via {post.citationTitle || 'public web search'} — open the link to inspect and save original full-resolution photos on Weibo.
                  </span>
                  {post.photoCount > 0 && (
                    <span className="font-mono-tabular text-[#A1A1AA]">
                      ~{post.photoCount} photos mentioned
                    </span>
                  )}
                </div>
              )}
            </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
