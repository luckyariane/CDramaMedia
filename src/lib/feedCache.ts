import type { PhotoAlert, TrackedActor, UserSettings, WeiboPost } from '../types';
import { comparePostsByDate } from './weiboUtils';

export const FEED_CACHE_KEY = 'cdrama_media_lens_cache_v1';
export const LEGACY_LOCAL_KEY = 'cdrama_media_lens_local_v1';

export const MAX_CACHED_ACTORS = 50;
export const MAX_CACHED_POSTS_PER_ACTOR = 10;
export const MAX_CACHED_ALERTS = 80;
export const MAX_KNOWN_POST_IDS_PER_ACTOR = 40;

export interface CachedFeedSnapshot {
  ownerId: string;
  settings: UserSettings;
  actors: TrackedActor[];
  postsByActor: Record<string, WeiboPost[]>;
  alerts: PhotoAlert[];
  lastGlobalCheck: string;
  savedAt: number;
}

interface PruneOptions {
  maxActors?: number;
  maxPostsPerActor?: number;
  maxAlerts?: number;
}

function parseAlertTimestamp(value: string): number {
  const parsed = Date.parse(value || '');
  return Number.isNaN(parsed) ? 0 : parsed;
}

export function prunePostsList(
  posts: WeiboPost[],
  maxPosts = MAX_CACHED_POSTS_PER_ACTOR
): WeiboPost[] {
  const seen = new Set<string>();
  const deduped: WeiboPost[] = [];

  for (const post of posts) {
    if (!post || typeof post !== 'object' || !post.postId) continue;
    if (seen.has(post.postId)) continue;
    seen.add(post.postId);
    deduped.push(post);
  }

  deduped.sort((a, b) => comparePostsByDate(a, b, 'desc'));
  return deduped.slice(0, maxPosts);
}

export function pruneAlertsList(
  alerts: PhotoAlert[],
  maxAlerts = MAX_CACHED_ALERTS
): PhotoAlert[] {
  const seen = new Set<string>();
  const deduped: PhotoAlert[] = [];

  for (const alert of alerts) {
    if (!alert || typeof alert !== 'object' || !alert.id) continue;
    if (seen.has(alert.id)) continue;
    seen.add(alert.id);
    deduped.push(alert);
  }

  deduped.sort((a, b) => {
    const diff = parseAlertTimestamp(b.detectedAt) - parseAlertTimestamp(a.detectedAt);
    if (diff !== 0) return diff;
    return (b.detectedAt || '').localeCompare(a.detectedAt || '');
  });

  return deduped.slice(0, maxAlerts);
}

export function mergeAndPrunePosts(
  freshPosts: WeiboPost[],
  existingPosts: WeiboPost[] = [],
  maxPosts = MAX_CACHED_POSTS_PER_ACTOR
): WeiboPost[] {
  return prunePostsList([...freshPosts, ...existingPosts], maxPosts);
}

export function pruneFeedSnapshot(
  snapshot: CachedFeedSnapshot,
  options: PruneOptions = {}
): CachedFeedSnapshot {
  const maxActors = options.maxActors ?? MAX_CACHED_ACTORS;
  const maxPostsPerActor = options.maxPostsPerActor ?? MAX_CACHED_POSTS_PER_ACTOR;
  const maxAlerts = options.maxAlerts ?? MAX_CACHED_ALERTS;

  const seenActors = new Set<string>();
  const prunedActors: TrackedActor[] = [];

  for (const actor of snapshot.actors || []) {
    if (!actor || typeof actor !== 'object' || !actor.id) continue;
    if (seenActors.has(actor.id)) continue;
    seenActors.add(actor.id);
    const knownPostIds = Array.isArray(actor.knownPostIds)
      ? Array.from(new Set(actor.knownPostIds.filter(Boolean))).slice(0, MAX_KNOWN_POST_IDS_PER_ACTOR)
      : [];
    prunedActors.push({
      ...actor,
      knownPostIds,
    });
    if (prunedActors.length >= maxActors) break;
  }

  const validActorIds = new Set(prunedActors.map((a) => a.id));
  const prunedPostsByActor: Record<string, WeiboPost[]> = {};

  for (const [actorId, list] of Object.entries(snapshot.postsByActor || {})) {
    if (!validActorIds.has(actorId) || !Array.isArray(list)) continue;
    const cleaned = prunePostsList(list, maxPostsPerActor);
    if (cleaned.length > 0) {
      prunedPostsByActor[actorId] = cleaned;
    }
  }

  const prunedAlerts = pruneAlertsList(
    Array.isArray(snapshot.alerts) ? snapshot.alerts : [],
    maxAlerts
  );

  return {
    ownerId: snapshot.ownerId || 'local',
    settings: snapshot.settings,
    actors: prunedActors,
    postsByActor: prunedPostsByActor,
    alerts: prunedAlerts,
    lastGlobalCheck: typeof snapshot.lastGlobalCheck === 'string' ? snapshot.lastGlobalCheck : '',
    savedAt: typeof snapshot.savedAt === 'number' ? snapshot.savedAt : Date.now(),
  };
}

function parseSnapshotFromStorage(
  key: string,
  defaultSettings: UserSettings,
  fallbackOwnerId?: string
): CachedFeedSnapshot | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedFeedSnapshot>;
    if (!parsed || typeof parsed !== 'object') return null;

    const ownerId =
      typeof parsed.ownerId === 'string' && parsed.ownerId
        ? parsed.ownerId
        : fallbackOwnerId || 'local';

    const settings: UserSettings =
      parsed.settings && typeof parsed.settings === 'object'
        ? { ...defaultSettings, ...parsed.settings, ownerId }
        : { ...defaultSettings, ownerId };

    return pruneFeedSnapshot({
      ownerId,
      settings,
      actors: Array.isArray(parsed.actors) ? parsed.actors : [],
      postsByActor:
        parsed.postsByActor && typeof parsed.postsByActor === 'object' ? parsed.postsByActor : {},
      alerts: Array.isArray(parsed.alerts) ? parsed.alerts : [],
      lastGlobalCheck: typeof parsed.lastGlobalCheck === 'string' ? parsed.lastGlobalCheck : '',
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    });
  } catch {
    return null;
  }
}

export function readFeedCache(defaultSettings: UserSettings): CachedFeedSnapshot | null {
  if (typeof window === 'undefined') return null;
  return (
    parseSnapshotFromStorage(FEED_CACHE_KEY, defaultSettings) ||
    parseSnapshotFromStorage(LEGACY_LOCAL_KEY, defaultSettings, 'local')
  );
}

export function readLegacyLocalCache(defaultSettings: UserSettings): CachedFeedSnapshot | null {
  if (typeof window === 'undefined') return null;
  return parseSnapshotFromStorage(LEGACY_LOCAL_KEY, defaultSettings, 'local');
}

function tryWriteStorage(key: string, value: string): boolean {
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

export function writeFeedCache(snapshot: Omit<CachedFeedSnapshot, 'savedAt'> & { savedAt?: number }): void {
  if (typeof window === 'undefined') return;

  const base: CachedFeedSnapshot = {
    ...snapshot,
    savedAt: snapshot.savedAt ?? Date.now(),
  };

  const attempts: PruneOptions[] = [
    {
      maxActors: MAX_CACHED_ACTORS,
      maxPostsPerActor: MAX_CACHED_POSTS_PER_ACTOR,
      maxAlerts: MAX_CACHED_ALERTS,
    },
    {
      maxActors: MAX_CACHED_ACTORS,
      maxPostsPerActor: 5,
      maxAlerts: 30,
    },
    {
      maxActors: 30,
      maxPostsPerActor: 2,
      maxAlerts: 15,
    },
  ];

  for (const caps of attempts) {
    const pruned = pruneFeedSnapshot(base, caps);
    const serialized = JSON.stringify(pruned);
    if (tryWriteStorage(FEED_CACHE_KEY, serialized)) {
      if (pruned.ownerId === 'local') {
        tryWriteStorage(LEGACY_LOCAL_KEY, serialized);
      }
      return;
    }
  }
}

export function clearFeedCache(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(FEED_CACHE_KEY);
  } catch {
    // Ignore storage errors
  }
}
