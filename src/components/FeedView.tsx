import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Download, ExternalLink, Link2, Plus, RefreshCw, RotateCcw } from 'lucide-react';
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

const STUDIO_EN_SUFFIX_RE =
  /\s+(?:official\s+)?(?:studio|workshop|management|agency|team|office|workroom)\b.*$/i;
const STUDIO_ZH_SUFFIX_RE = /(?:官方)?(?:工作室|工作站|官方微博|官微|官博|团队|后援会)$/;
const HAS_CJK_RE = /[\u4e00-\u9fff]/;

function isStudioLikeActor(actor: TrackedActor): boolean {
  const en = (actor.name || '').trim();
  const zh = (actor.chineseName || '').trim();
  return STUDIO_EN_SUFFIX_RE.test(en) || STUDIO_ZH_SUFFIX_RE.test(zh) || STUDIO_ZH_SUFFIX_RE.test(en);
}

function getEnglishGroupKey(actor: TrackedActor): string {
  const raw = (actor.name || '').trim();
  if (!raw || HAS_CJK_RE.test(raw)) return '';
  return raw
    .replace(STUDIO_EN_SUFFIX_RE, '')
    .replace(/\s+(?:official|weibo)$/i, '')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function getChineseGroupKey(actor: TrackedActor): string {
  const raw = (actor.chineseName || actor.name || '').trim();
  if (!raw || !HAS_CJK_RE.test(raw)) return '';
  return raw.replace(STUDIO_ZH_SUFFIX_RE, '').replace(/\s+/g, '').trim();
}

interface ActorGroup {
  primaryId: string;
  label: string;
  sortLabel: string;
  actorIds: string[];
  actors: TrackedActor[];
}

function buildSortedActorGroups(actors: TrackedActor[]): ActorGroup[] {
  const parent = actors.map((_, idx) => idx);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[rb] = ra;
  };

  const firstByEn = new Map<string, number>();
  const firstByZh = new Map<string, number>();

  actors.forEach((actor, idx) => {
    const enKey = getEnglishGroupKey(actor);
    if (enKey) {
      const prev = firstByEn.get(enKey);
      if (prev !== undefined) union(prev, idx);
      else firstByEn.set(enKey, idx);
    }
    const zhKey = getChineseGroupKey(actor);
    if (zhKey) {
      const prev = firstByZh.get(zhKey);
      if (prev !== undefined) union(prev, idx);
      else firstByZh.set(zhKey, idx);
    }
  });

  const buckets = new Map<number, TrackedActor[]>();
  actors.forEach((actor, idx) => {
    const root = find(idx);
    const list = buckets.get(root);
    if (list) list.push(actor);
    else buckets.set(root, [actor]);
  });

  const groups: ActorGroup[] = [];
  for (const list of buckets.values()) {
    // Prefer the main personal page (non-studio) as the primary record & display name
    const sortedMembers = [...list].sort((a, b) => {
      const aStudio = isStudioLikeActor(a) ? 1 : 0;
      const bStudio = isStudioLikeActor(b) ? 1 : 0;
      if (aStudio !== bStudio) return aStudio - bStudio;
      return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    });
    const primary = sortedMembers[0];
    const displayBase = primary.name;

    groups.push({
      primaryId: primary.id,
      label: displayBase,
      sortLabel: displayBase,
      actorIds: sortedMembers.map((m) => m.id),
      actors: sortedMembers,
    });
  }

  return groups.sort((a, b) =>
    a.sortLabel.localeCompare(b.sortLabel, undefined, { sensitivity: 'base' })
  );
}

interface FeedViewProps {
  actors: TrackedActor[];
  posts: WeiboPost[];
  alerts: PhotoAlert[];
  lastGlobalCheck: string;
  checkingAll: boolean;
  filterMode?: 'all' | 'new';
  selectedActorId?: string;
  onFilterModeChange?: (mode: 'all' | 'new') => void;
  onSelectedActorIdChange?: (actorId: string) => void;
  onAddByInput: (input: string) => Promise<void>;
  onOpenLightbox: (post: WeiboPost, photoIndex: number) => void;
  onGoToDiscover: () => void;
  onCheckAll: () => void;
  onClearAlerts?: (alertIds: string[]) => void;
  onClearNewPost?: (actorId: string, postId: string) => void;
  onClearAllNew?: () => void;
  onRestoreAlerts?: (restored: PhotoAlert[]) => void;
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
  onClearAlerts,
  onClearNewPost,
  onClearAllNew,
  onRestoreAlerts,
  onToast,
}: FeedViewProps) {
  const [urlInput, setUrlInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [internalFilterMode, setInternalFilterMode] = useState<'all' | 'new'>('all');
  const [internalActorId, setInternalActorId] = useState<string>('all');
  const [failedImages, setFailedImages] = useState<Set<string>>(new Set());
  const [undoBatch, setUndoBatch] = useState<{ items: PhotoAlert[]; label: string } | null>(null);
  const undoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) {
        window.clearTimeout(undoTimerRef.current);
      }
    };
  }, []);

  const filterMode = controlledFilterMode ?? internalFilterMode;
  const setFilterMode = onFilterModeChange ?? setInternalFilterMode;
  const selectedActorId = controlledActorId ?? internalActorId;
  const setSelectedActorId = onSelectedActorIdChange ?? setInternalActorId;

  const totalPhotos = useMemo(
    () => posts.reduce((acc, p) => acc + p.photos.length, 0),
    [posts]
  );
  const unreadAlertList = useMemo(
    () => alerts.filter((a) => !a.read),
    [alerts]
  );
  const unreadAlerts = unreadAlertList.length;

  const unreadAlertsByPostKey = useMemo(() => {
    const map = new Map<string, PhotoAlert[]>();
    for (const alert of unreadAlertList) {
      const key = `${alert.actorId}_${alert.postId}`;
      const existing = map.get(key);
      if (existing) {
        existing.push(alert);
      } else {
        map.set(key, [alert]);
      }
    }
    return map;
  }, [unreadAlertList]);

  const handleClearTargets = (targets: PhotoAlert[], label: string) => {
    if (!onClearAlerts || targets.length === 0) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
    }
    setUndoBatch({ items: targets, label });
    onClearAlerts(targets.map((a) => a.id));
    undoTimerRef.current = window.setTimeout(() => {
      setUndoBatch(null);
    }, 8000);
  };

  const handleUndoClear = () => {
    if (!undoBatch || !onRestoreAlerts) return;
    if (undoTimerRef.current) {
      window.clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    onRestoreAlerts(undoBatch.items);
    onToast(`Restored ${undoBatch.items.length} alert${undoBatch.items.length === 1 ? '' : 's'}.`);
    setUndoBatch(null);
  };

  const actorGroups = useMemo(() => buildSortedActorGroups(actors), [actors]);

  const selectedGroup = useMemo(() => {
    if (selectedActorId === 'all') return null;
    return actorGroups.find((g) => g.actorIds.includes(selectedActorId)) || null;
  }, [actorGroups, selectedActorId]);

  const selectedActorIdSet = useMemo(() => {
    if (!selectedGroup) {
      return selectedActorId !== 'all' ? new Set([selectedActorId]) : null;
    }
    return new Set(selectedGroup.actorIds);
  }, [selectedActorId, selectedGroup]);

  const selectValue = selectedGroup ? selectedGroup.primaryId : selectedActorId;

  const filteredPosts = useMemo(() => {
    return posts.filter((p) => {
      if (selectedActorIdSet && (!p.actorId || !selectedActorIdSet.has(p.actorId))) return false;
      if (filterMode === 'new') {
        const hasUnreadAlert = unreadAlertsByPostKey.has(`${p.actorId || ''}_${p.postId}`);
        if (!p.isNew && !hasUnreadAlert) return false;
      }
      return true;
    });
  }, [posts, selectedActorIdSet, filterMode, unreadAlertsByPostKey]);

  const newPostsCount = useMemo(
    () =>
      posts.filter(
        (p) => p.isNew || unreadAlertsByPostKey.has(`${p.actorId || ''}_${p.postId}`)
      ).length,
    [posts, unreadAlertsByPostKey]
  );

  const unfilteredMatchingCount = useMemo(() => {
    if (!selectedActorIdSet) return filteredPosts.length;
    return filterMode === 'new' ? newPostsCount : posts.length;
  }, [filteredPosts.length, filterMode, newPostsCount, posts.length, selectedActorIdSet]);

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
                  className="flex-1 min-w-0 px-4 py-3 text-sm bg-[#1A1A1E] text-[#F4F4F5] placeholder-[#71717A] border border-[#2C2C33] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#9333EA]/30 focus:border-[#9333EA]"
                />
                <button
                  type="submit"
                  disabled={submitting || !urlInput.trim()}
                  className="px-5 py-3 text-sm font-medium bg-[#9333EA] hover:bg-[#7E22CE] text-white rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
                >
                  <Plus className="w-4 h-4" />
                  {submitting ? 'Checking...' : 'Track & Check'}
                </button>
              </form>

              <div className="flex flex-wrap items-center gap-4 text-xs text-[#A1A1AA]">
                <button
                  type="button"
                  onClick={onGoToDiscover}
                  className="font-medium text-[#F4F4F5] underline underline-offset-4 hover:text-[#C084FC] cursor-pointer"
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
          <div className={`font-display text-3xl font-semibold font-mono-tabular ${unreadAlerts > 0 ? 'text-[#C084FC]' : 'text-[#F4F4F5]'}`}>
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

      {undoBatch && (
        <div
          role="status"
          className="sticky top-[108px] md:top-[76px] z-20 bg-[#232328] border border-[#3F3F46] rounded-xl px-4 py-3 flex items-center justify-between gap-3 text-xs text-[#F4F4F5] shadow-lg"
        >
          <span>{undoBatch.label}</span>
          <button
            type="button"
            onClick={handleUndoClear}
            className="px-3 py-1.5 font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-md flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Undo
          </button>
        </div>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-[#1A1A1E] border border-[#2C2C33] rounded-lg">
          {([
            { id: 'all', label: 'All updates' },
            { id: 'new', label: 'New only' },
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
            value={selectValue}
            onChange={(e) => setSelectedActorId(e.target.value)}
            aria-label="Filter by actor"
            className="px-3 py-1.5 text-xs font-medium bg-[#1A1A1E] border border-[#2C2C33] rounded-lg text-[#F4F4F5] focus:outline-none cursor-pointer"
          >
            <option value="all">All actors</option>
            {actorGroups.map((group) => (
              <option key={group.primaryId} value={group.primaryId}>
                {group.label}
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

          {onClearAlerts && (alerts.length > 0 || newPostsCount > 0) && (
            <button
              type="button"
              onClick={() => {
                if (alerts.length > 0) {
                  handleClearTargets(
                    alerts,
                    `Cleared ${alerts.length} alert${alerts.length === 1 ? '' : 's'}.`
                  );
                }
                if (onClearAllNew && newPostsCount > 0) {
                  onClearAllNew();
                  if (alerts.length === 0) {
                    onToast('Cleared new flags from feed.');
                  }
                }
              }}
              className="text-xs font-medium text-[#8E8E98] hover:text-[#F4F4F5] underline underline-offset-4 whitespace-nowrap cursor-pointer"
            >
              Clear alerts
            </button>
          )}
        </div>
      </div>

      {selectedActorIdSet && filteredPosts.length > 0 && unfilteredMatchingCount > filteredPosts.length && (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs text-[#A1A1AA]">
          <span>
            Filtered to <span className="font-medium text-[#F4F4F5]">{selectedGroup?.label || 'one actor'}</span> —{' '}
            {unfilteredMatchingCount - filteredPosts.length}{' '}
            {filterMode === 'new' ? 'more new ' : 'more '}
            post{unfilteredMatchingCount - filteredPosts.length === 1 ? '' : 's'} under other accounts.
          </span>
          <button
            type="button"
            onClick={() => setSelectedActorId('all')}
            className="font-medium text-[#F4F4F5] hover:text-[#C084FC] underline underline-offset-4 whitespace-nowrap cursor-pointer"
          >
            Show all actors
          </button>
        </div>
      )}

      {/* Updates & Photo Gallery */}
      {filteredPosts.length === 0 ? (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-10 text-center space-y-3">
          <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">No matching posts yet</h2>
          {selectedActorIdSet && unfilteredMatchingCount > 0 ? (
            <>
              <p className="text-sm text-[#A1A1AA]">
                Filtered to {selectedGroup?.label || 'one actor'} — {unfilteredMatchingCount}{' '}
                {filterMode === 'new' ? 'new ' : ''}post{unfilteredMatchingCount === 1 ? '' : 's'} available under other accounts.
              </p>
              <button
                type="button"
                onClick={() => setSelectedActorId('all')}
                className="px-4 py-2 text-xs font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-lg transition-colors cursor-pointer"
              >
                Show all actors
              </button>
            </>
          ) : (
            <p className="text-sm text-[#A1A1AA]">
              Try switching filters or run a check to pull the latest public updates.
            </p>
          )}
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
            const postUnreadAlerts =
              unreadAlertsByPostKey.get(`${post.actorId || ''}_${post.postId}`) || [];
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
                    <button
                      type="button"
                      onClick={() => {
                        if (!post.actorId) return;
                        const match = actorGroups.find((g) => g.actorIds.includes(post.actorId!));
                        const targetId = match ? match.primaryId : post.actorId;
                        setSelectedActorId(selectValue === targetId ? 'all' : targetId);
                      }}
                      title={
                        selectedGroup?.actorIds.includes(post.actorId || '')
                          ? 'Show all actors'
                          : 'Filter feed to this actor and studio'
                      }
                      className="font-display text-lg font-semibold text-[#F4F4F5] hover:text-[#C084FC] transition-colors text-left cursor-pointer"
                    >
                      {displayName}
                    </button>
                    {showOriginalZh && (
                      <span className="text-xs text-[#8E8E98]">
                        {actorRecord.chineseName}
                      </span>
                    )}
                    {(post.isNew || postUnreadAlerts.length > 0) && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-[#C084FC]">New</span>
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
                  {((onClearAlerts && postUnreadAlerts.length > 0) ||
                    (onClearNewPost && post.actorId && post.isNew)) && (
                    <button
                      type="button"
                      onClick={() => {
                        if (postUnreadAlerts.length > 0 && onClearAlerts) {
                          handleClearTargets(
                            postUnreadAlerts,
                            `Cleared alert for ${displayName}.`
                          );
                        } else if (post.actorId && onClearNewPost) {
                          onClearNewPost(post.actorId, post.postId);
                          onToast(`Cleared new flag for ${displayName}.`);
                        }
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] border border-[#2C2C33] hover:bg-[#232328] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      Clear alert
                    </button>
                  )}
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
