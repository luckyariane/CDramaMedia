import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { Cloud, LogOut, RefreshCw } from 'lucide-react';
import { auth, googleProvider } from './firebase';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FeedView } from './components/FeedView';
import { TrackedView } from './components/TrackedView';
import { DiscoverView } from './components/DiscoverView';
import { AlertsView } from './components/AlertsView';
import { PhotoLightbox } from './components/PhotoLightbox';
import { PWAInstallButton } from './components/PWAInstallButton';
import type {
  CheckActorResponse,
  DiscoveryResult,
  PhotoAlert,
  TrackedActor,
  UserSettings,
  WeiboPost,
} from './types';
import {
  clearActorNewCount,
  deleteActorDoc,
  deleteAlertDoc,
  ensureUserProfile,
  loadActors,
  loadAlerts,
  loadPostsForActor,
  markAlertReadDoc,
  renameActorDoc,
  saveActorDoc,
  saveActorPosts,
  saveAlertDoc,
  toggleActorAlertDoc,
  updateUserSettings,
} from './lib/firestoreStore';
import {
  comparePostsByDate,
  hasChineseText,
  playAlertChime,
  sendBrowserNotification,
  toSafeFirestoreId,
} from './lib/weiboUtils';
import {
  patchSavedUIState,
  readSavedUIState,
  type FeedFilterMode,
  type NavTab,
} from './lib/viewState';

import {
  clearFeedCache,
  MAX_CACHED_ALERTS,
  MAX_KNOWN_POST_IDS_PER_ACTOR,
  mergeAndPrunePosts,
  pruneAlertsList,
  readFeedCache,
  readLegacyLocalCache,
  writeFeedCache,
} from './lib/feedCache';

const DEFAULT_SETTINGS: UserSettings = {
  ownerId: 'local',
  displayName: 'Local',
  autoCheckMinutes: 0,
  soundAlerts: true,
  browserAlerts: false,
};

const WAKE_CHECK_STALE_MS = 60 * 60 * 1000;
const WAKE_CHECK_COOLDOWN_MS = 2 * 60 * 1000;

function isCheckStale(lastCheckedIso: string): boolean {
  if (!lastCheckedIso) return true;
  const parsed = Date.parse(lastCheckedIso);
  if (Number.isNaN(parsed)) return true;
  return Date.now() - parsed >= WAKE_CHECK_STALE_MS;
}

function CDramaMediaLensApp() {
  const initialUIState = useMemo(() => readSavedUIState(), []);
  const initialCache = useMemo(() => readFeedCache(DEFAULT_SETTINGS), []);
  const [activeTab, setActiveTab] = useState<NavTab>(initialUIState.activeTab);
  const [feedFilter, setFeedFilter] = useState<FeedFilterMode>(initialUIState.feedFilter);
  const [feedActorId, setFeedActorId] = useState<string>(initialUIState.feedActorId);
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const [settings, setSettings] = useState<UserSettings>(
    initialCache?.settings || DEFAULT_SETTINGS
  );
  const [actors, setActors] = useState<TrackedActor[]>(initialCache?.actors || []);
  const [postsByActor, setPostsByActor] = useState<Record<string, WeiboPost[]>>(
    initialCache?.postsByActor || {}
  );
  const [alerts, setAlerts] = useState<PhotoAlert[]>(initialCache?.alerts || []);

  const [checkingIds, setCheckingIds] = useState<Set<string>>(new Set());
  const [checkingAll, setCheckingAll] = useState(false);
  const [checkProgress, setCheckProgress] = useState<{ done: number; total: number } | null>(null);
  const [lastGlobalCheck, setLastGlobalCheck] = useState(initialCache?.lastGlobalCheck || '');
  const [toast, setToast] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<{ post: WeiboPost; index: number } | null>(null);
  const [notificationPermission, setNotificationPermission] = useState<NotificationPermission | 'unsupported'>(() => {
    if (typeof Notification === 'undefined') return 'unsupported';
    return Notification.permission;
  });
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));

  const toastTimerRef = useRef<number | null>(null);
  const activeOwnerIdRef = useRef<string>(initialCache?.ownerId || 'local');
  const postsByActorRef = useRef<Record<string, WeiboPost[]>>(postsByActor);
  postsByActorRef.current = postsByActor;
  const restoredLightboxRef = useRef(false);
  const restoredScrollRef = useRef(false);
  const lastViewedPostDomIdRef = useRef<string | null>(null);
  const activeTabRef = useRef<NavTab>(activeTab);
  activeTabRef.current = activeTab;
  const lightboxOpenRef = useRef(false);
  lightboxOpenRef.current = Boolean(lightbox);
  const checkingAllRef = useRef(false);
  checkingAllRef.current = checkingAll;
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;
  const authReadyRef = useRef(authReady);
  authReadyRef.current = authReady;
  const syncingRef = useRef(syncing);
  syncingRef.current = syncing;
  const actorsRef = useRef<TrackedActor[]>(actors);
  actorsRef.current = actors;
  const lastGlobalCheckRef = useRef(lastGlobalCheck);
  lastGlobalCheckRef.current = lastGlobalCheck;
  const lastWakeAttemptRef = useRef(0);

  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Persist tab & feed filters immediately whenever they change
  useEffect(() => {
    patchSavedUIState({ activeTab, feedFilter, feedActorId });
  }, [activeTab, feedFilter, feedActorId]);

  // Continuously save scroll position (and flush on visibilitychange/pagehide right before iOS switches to Discord)
  useEffect(() => {
    let rafId = 0;

    const saveCurrentScroll = () => {
      if (lightboxOpenRef.current) return;
      patchSavedUIState({
        scrollYByTab: { [activeTabRef.current]: window.scrollY || 0 },
      });
    };

    const handleScroll = () => {
      if (lightboxOpenRef.current || rafId) return;
      rafId = window.requestAnimationFrame(() => {
        rafId = 0;
        saveCurrentScroll();
      });
    };

    const handleHide = () => {
      saveCurrentScroll();
    };

    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') handleHide();
    };

    window.addEventListener('scroll', handleScroll, { passive: true });
    window.addEventListener('pagehide', handleHide);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', handleScroll);
      window.removeEventListener('pagehide', handleHide);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  // Auth listener & background Firestore hydration (keeps cached feed visible on reopen)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        if (activeOwnerIdRef.current !== 'local') {
          clearFeedCache();
          const local = readLegacyLocalCache(DEFAULT_SETTINGS);
          setSettings(local?.settings || DEFAULT_SETTINGS);
          setActors(local?.actors || []);
          setPostsByActor(local?.postsByActor || {});
          setAlerts(local?.alerts || []);
          setLastGlobalCheck(local?.lastGlobalCheck || '');
          restoredLightboxRef.current = false;
          restoredScrollRef.current = false;
        }
        activeOwnerIdRef.current = 'local';
        return;
      }

      const switchedAccount = activeOwnerIdRef.current !== nextUser.uid;
      activeOwnerIdRef.current = nextUser.uid;

      if (switchedAccount) {
        setSettings({ ...DEFAULT_SETTINGS, ownerId: nextUser.uid });
        setActors([]);
        setPostsByActor({});
        setAlerts([]);
        setLastGlobalCheck('');
        restoredLightboxRef.current = false;
        restoredScrollRef.current = false;
      }

      setSyncing(true);
      try {
        const profile = await ensureUserProfile(
          nextUser.uid,
          nextUser.displayName || nextUser.email?.split('@')[0] || 'Viewer'
        );
        if (activeOwnerIdRef.current !== nextUser.uid) return;
        setSettings(profile);

        const [loadedActors, loadedAlerts] = await Promise.all([
          loadActors(nextUser.uid),
          loadAlerts(nextUser.uid),
        ]);
        if (activeOwnerIdRef.current !== nextUser.uid) return;

        const postEntries = await Promise.all(
          loadedActors.slice(0, 15).map(async (actor) => {
            const posts = await loadPostsForActor(nextUser.uid, actor.id);
            return [actor.id, posts] as const;
          })
        );
        if (activeOwnerIdRef.current !== nextUser.uid) return;

        const validActorIds = new Set(loadedActors.map((a) => a.id));
        const mapped: Record<string, WeiboPost[]> = {};

        // Carry over cached posts for tracked actors beyond the initial 15 fetched
        for (const [cachedId, cachedList] of Object.entries(postsByActorRef.current)) {
          if (validActorIds.has(cachedId) && !switchedAccount) {
            mapped[cachedId] = mergeAndPrunePosts(cachedList);
          }
        }
        for (const [id, list] of postEntries) {
          const prior = switchedAccount ? [] : postsByActorRef.current[id] || [];
          mapped[id] = mergeAndPrunePosts(list, prior);
        }

        const prunedAlerts = pruneAlertsList(loadedAlerts, MAX_CACHED_ALERTS);
        const latestChecked =
          loadedActors
            .map((a) => a.lastCheckedAt)
            .filter(Boolean)
            .sort()
            .pop() || '';

        setActors(loadedActors);
        setAlerts(prunedAlerts);
        setPostsByActor(mapped);
        if (latestChecked) {
          setLastGlobalCheck(latestChecked);
        }

        writeFeedCache({
          ownerId: nextUser.uid,
          settings: profile,
          actors: loadedActors,
          postsByActor: mapped,
          alerts: prunedAlerts,
          lastGlobalCheck: latestChecked,
        });
      } catch {
        showToast(
          !switchedAccount && Object.keys(postsByActorRef.current).length > 0
            ? 'Showing cached feed — cloud sync unavailable right now.'
            : 'Signed in, but cloud data could not be loaded right now.'
        );
      } finally {
        setSyncing(false);
      }
    });

    return () => unsubscribe();
  }, [showToast]);

  // Persist pruned feed snapshot automatically for both Local mode and signed-in accounts
  useEffect(() => {
    if (!authReady || syncing) return;
    const ownerId = user?.uid || 'local';
    if (activeOwnerIdRef.current !== ownerId) return;

    writeFeedCache({
      ownerId,
      settings,
      actors,
      postsByActor,
      alerts,
      lastGlobalCheck,
    });
  }, [authReady, syncing, user, settings, actors, postsByActor, alerts, lastGlobalCheck]);

  const handleSignIn = async () => {
    try {
      await signInWithPopup(auth, googleProvider);
      showToast('Signed in. Your tracked actors and alerts will sync automatically.');
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/unauthorized-domain') {
        showToast(
          `Sign-in blocked for "${window.location.hostname}". Open localhost or add this domain in Firebase Auth Authorized domains — or keep using Local mode!`
        );
      } else if (code === 'auth/popup-blocked') {
        showToast('Sign-in popup was blocked by your browser. Allow popups for this site or keep using Local mode.');
      } else if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('Sign-in popup was closed. Your watchlist still saves locally in this browser.');
      } else if (code === 'auth/operation-not-allowed') {
        showToast('Google Sign-In is not enabled in Firebase Authentication yet.');
      } else {
        showToast(`Could not sign in${code ? ` (${code})` : ''}. Your watchlist still saves locally in this browser.`);
      }
    }
  };

  const handleSignOut = async () => {
    try {
      await signOut(auth);
      showToast('Signed out.');
    } catch {
      showToast('Could not sign out right now.');
    }
  };

  const checkSingleActor = useCallback(
    async (actor: TrackedActor, isInitialAdd = false): Promise<number> => {
      setCheckingIds((prev) => new Set(prev).add(actor.id));
      try {
        const existingActorPosts = isInitialAdd ? [] : postsByActorRef.current[actor.id] || [];
        const existingByPostId = new Map(existingActorPosts.map((p) => [p.postId, p]));
        const detailSkipIds = isInitialAdd
          ? []
          : existingActorPosts
              .filter((p) => p.text && !p.text.startsWith('Public Weibo photo set ('))
              .map((p) => p.postId)
              .slice(0, 60);

        const res = await fetch('/api/weibo/check', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: actor.profileUrl || actor.weiboUid || actor.name,
            name: hasChineseText(actor.name) ? '' : actor.name,
            chineseName: actor.chineseName,
            knownPostIds: isInitialAdd ? [] : actor.knownPostIds,
            detailSkipIds,
          }),
        });
        const data = (await res.json()) as CheckActorResponse & { error?: string };
        if (!res.ok) {
          showToast(data.error || `Could not check ${actor.name}.`);
          return 0;
        }

        const checkedAt = data.checkedAt || new Date().toISOString();
        const priorKnown = new Set(isInitialAdd ? [] : actor.knownPostIds);
        const resolvedActorName = data.profile.name || actor.name;

        const normalizedPosts: WeiboPost[] = (data.posts || []).map((p) => {
          const isNew = priorKnown.size > 0 ? !priorKnown.has(p.postId) : true;
          const cachedPost = existingByPostId.get(p.postId);
          const isPlaceholder =
            !p.text || p.text.startsWith('Public Weibo photo set (');
          const keepCachedDetails =
            Boolean(cachedPost) &&
            isPlaceholder &&
            Boolean(cachedPost?.text && !cachedPost.text.startsWith('Public Weibo photo set ('));

          return {
            ...p,
            text: keepCachedDetails ? cachedPost!.text : p.text,
            postedAt: keepCachedDetails ? cachedPost!.postedAt || p.postedAt : p.postedAt,
            postUrl:
              keepCachedDetails && cachedPost!.postUrl && !cachedPost!.postUrl.includes('tabtype=album')
                ? cachedPost!.postUrl
                : p.postUrl,
            actorId: actor.id,
            actorName: resolvedActorName,
            isNew,
          };
        });

        const freshPosts = normalizedPosts.filter((p) =>
          priorKnown.size > 0 ? !priorKnown.has(p.postId) : false
        );

        const updatedKnownIds = Array.from(
          new Set([...normalizedPosts.map((p) => p.postId), ...actor.knownPostIds])
        ).slice(0, MAX_KNOWN_POST_IDS_PER_ACTOR);

        const mergedPosts = mergeAndPrunePosts(normalizedPosts, existingActorPosts);

        const newPhotoCountAdded = freshPosts.reduce(
          (sum, p) => sum + Math.max(p.photos.length, p.photoCount > 0 ? p.photoCount : 1),
          0
        );

        const updatedActor: TrackedActor = {
          ...actor,
          weiboUid: toSafeFirestoreId(data.profile.weiboUid || actor.weiboUid, actor.weiboUid),
          name: data.profile.name || actor.name,
          chineseName: data.profile.chineseName || actor.chineseName,
          profileUrl: data.profile.profileUrl || actor.profileUrl,
          avatarUrl: data.profile.avatarUrl || actor.avatarUrl,
          verifiedReason: data.profile.verifiedReason || actor.verifiedReason,
          followersText: data.profile.followersText || actor.followersText,
          sourceMode: data.sourceMode,
          lastCheckedAt: checkedAt,
          lastPostId: mergedPosts[0]?.postId || actor.lastPostId,
          lastPostCreatedAt: mergedPosts[0]?.postedAt || actor.lastPostCreatedAt,
          newPhotoCount: isInitialAdd
            ? 0
            : actor.newPhotoCount + newPhotoCountAdded,
          knownPostIds: updatedKnownIds,
        };

        setActors((prev) => {
          const exists = prev.some((a) => a.id === actor.id);
          return exists ? prev.map((a) => (a.id === actor.id ? updatedActor : a)) : [updatedActor, ...prev];
        });
        setPostsByActor((prev) => ({
          ...prev,
          [actor.id]: mergedPosts,
        }));
        setLastGlobalCheck(checkedAt);

        const bgWrites: Promise<unknown>[] = [];
        if (user) {
          bgWrites.push(
            saveActorDoc(user.uid, updatedActor, isInitialAdd),
            saveActorPosts(user.uid, actor.id, mergedPosts)
          );
        }

        // Create alerts for newly detected posts (when actor alerts are on)
        if (!isInitialAdd && actor.alertsEnabled && freshPosts.length > 0) {
          const createdAlerts: PhotoAlert[] = [];
          for (const fp of freshPosts.slice(0, 5)) {
            const alertObj: PhotoAlert = {
              id: toSafeFirestoreId(`al_${actor.id}_${fp.postId}`, `al_${Date.now()}`),
              ownerId: user?.uid || 'local',
              actorId: actor.id,
              actorName: updatedActor.name,
              weiboUid: updatedActor.weiboUid,
              postId: fp.postId,
              postUrl: fp.postUrl,
              caption: fp.text.slice(0, 380),
              photoCount: Math.max(fp.photos.length, fp.photoCount),
              previewPhotoUrl: fp.photos[0]?.thumbUrl || '',
              photoUrls: fp.photos.map((ph) => ph.largeUrl).slice(0, 18),
              sourceMode: fp.sourceMode,
              read: false,
              detectedAt: checkedAt,
            };
            createdAlerts.push(alertObj);
            if (user) {
              bgWrites.push(saveAlertDoc(user.uid, alertObj));
            }
          }

          if (createdAlerts.length > 0) {
            setAlerts((prev) => pruneAlertsList([...createdAlerts, ...prev], MAX_CACHED_ALERTS));
            if (settings.soundAlerts) playAlertChime();
            if (settings.browserAlerts) {
              sendBrowserNotification(
                `${updatedActor.name} posted new updates`,
                createdAlerts[0].caption.slice(0, 120)
              );
            }
          }
          if (bgWrites.length > 0) {
            void Promise.allSettled(bgWrites);
          }
          return createdAlerts.length;
        }

        if (bgWrites.length > 0) {
          void Promise.allSettled(bgWrites);
        }
        return isInitialAdd ? normalizedPosts.length : 0;
      } catch {
        showToast(`Check failed for ${actor.name}.`);
        return 0;
      } finally {
        setCheckingIds((prev) => {
          const next = new Set(prev);
          next.delete(actor.id);
          return next;
        });
      }
    },
    [settings.browserAlerts, settings.soundAlerts, showToast, user]
  );

  const handleAddByInput = useCallback(
    async (rawInput: string) => {
      const cleaned = rawInput.trim();
      if (!cleaned) return;
      const uidMatch = cleaned.match(/(?:\/u\/|\/profile\/|^)([0-9]{5,20})(?:$|[/?#])/);
      const provisionalUid = uidMatch ? uidMatch[1] : toSafeFirestoreId(cleaned.toLowerCase(), `actor_${Date.now()}`);
      const actorId = toSafeFirestoreId(`act_${provisionalUid}`, `act_${Date.now()}`);

      const existing = actors.find(
        (a) => a.id === actorId || a.weiboUid === provisionalUid
      );
      if (existing) {
        showToast(`${existing.name} is already tracked — checking now.`);
        await checkSingleActor(existing, false);
        return;
      }

      const newActor: TrackedActor = {
        id: actorId,
        ownerId: user?.uid || 'local',
        weiboUid: provisionalUid,
        name: uidMatch ? `Weibo ${uidMatch[1]}` : cleaned.slice(0, 80),
        chineseName: '',
        profileUrl: uidMatch ? `https://weibo.com/u/${uidMatch[1]}` : cleaned.startsWith('http') ? cleaned : `https://weibo.com`,
        avatarUrl: '',
        verifiedReason: '',
        followersText: '',
        category: 'C-Drama',
        sourceMode: 'pending',
        alertsEnabled: true,
        lastCheckedAt: '',
        lastPostId: '',
        lastPostCreatedAt: '',
        newPhotoCount: 0,
        knownPostIds: [],
      };

      setActors((prev) => [newActor, ...prev]);
      const foundCount = await checkSingleActor(newActor, true);
      showToast(
        foundCount > 0
          ? `Added and loaded ${foundCount} recent update${foundCount === 1 ? '' : 's'}.`
          : 'Added to watchlist.'
      );
    },
    [actors, checkSingleActor, showToast, user?.uid]
  );

  const handleTrackDiscovery = useCallback(
    async (item: DiscoveryResult) => {
      const safeUid = toSafeFirestoreId(item.weiboUid || item.name.toLowerCase(), `actor_${Date.now()}`);
      const actorId = toSafeFirestoreId(`act_${safeUid}`, `act_${Date.now()}`);

      const existing = actors.find(
        (a) => a.id === actorId || a.weiboUid === safeUid || a.name.toLowerCase() === item.name.toLowerCase()
      );
      if (existing) {
        showToast(`${existing.name} is already tracked.`);
        return;
      }

      const newActor: TrackedActor = {
        id: actorId,
        ownerId: user?.uid || 'local',
        weiboUid: safeUid,
        name: item.name,
        chineseName: item.chineseName,
        profileUrl: item.profileUrl,
        avatarUrl: '',
        verifiedReason: item.description,
        followersText: '',
        category: item.category || 'C-Drama',
        sourceMode: 'pending',
        alertsEnabled: true,
        lastCheckedAt: '',
        lastPostId: '',
        lastPostCreatedAt: '',
        newPhotoCount: 0,
        knownPostIds: [],
      };

      setActors((prev) => [newActor, ...prev]);
      await checkSingleActor(newActor, true);
    },
    [actors, checkSingleActor, user?.uid]
  );

  const handleCheckAll = useCallback(async () => {
    if (actors.length === 0) {
      setActiveTab('discover');
      showToast('Add or discover an actor first to check for new photos.');
      return;
    }
    if (checkingAllRef.current) return;
    checkingAllRef.current = true;
    setCheckingAll(true);
    const snapshot = [...actors];
    setCheckProgress({ done: 0, total: snapshot.length });
    let totalNewAlerts = 0;
    let completed = 0;
    let nextIndex = 0;
    const concurrency = Math.min(4, snapshot.length);

    try {
      const worker = async () => {
        while (nextIndex < snapshot.length) {
          const idx = nextIndex++;
          const actor = snapshot[idx];
          totalNewAlerts += await checkSingleActor(actor, false);
          completed += 1;
          setCheckProgress({ done: completed, total: snapshot.length });
        }
      };

      await Promise.all(Array.from({ length: concurrency }, () => worker()));
      showToast(
        totalNewAlerts > 0
          ? `Found ${totalNewAlerts} new photo update${totalNewAlerts === 1 ? '' : 's'}!`
          : 'All tracked accounts checked — no new posts yet.'
      );
    } finally {
      checkingAllRef.current = false;
      setCheckingAll(false);
      setCheckProgress(null);
    }
  }, [actors, checkSingleActor, showToast]);

  // Optional auto-check timer
  useEffect(() => {
    if (!settings.autoCheckMinutes || settings.autoCheckMinutes <= 0 || actors.length === 0) {
      return;
    }
    const intervalMs = settings.autoCheckMinutes * 60 * 1000;
    const id = window.setInterval(() => {
      void handleCheckAll();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [actors.length, handleCheckAll, settings.autoCheckMinutes]);

  // Auto-run Check All when opening or waking the app if it hasn't been refreshed in the last hour
  const handleCheckAllRef = useRef(handleCheckAll);
  handleCheckAllRef.current = handleCheckAll;

  useEffect(() => {
    const maybeRunWakeCheck = () => {
      if (!authReadyRef.current || syncingRef.current) return;
      if (!isOnlineRef.current) return;
      if (checkingAllRef.current) return;
      if (actorsRef.current.length === 0) return;
      if (!isCheckStale(lastGlobalCheckRef.current)) return;

      const now = Date.now();
      if (now - lastWakeAttemptRef.current < WAKE_CHECK_COOLDOWN_MS) return;
      lastWakeAttemptRef.current = now;

      void handleCheckAllRef.current();
    };

    if (authReady && !syncing && actors.length > 0 && document.visibilityState === 'visible') {
      maybeRunWakeCheck();
    }

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        maybeRunWakeCheck();
      }
    };

    const handlePageShow = () => {
      maybeRunWakeCheck();
    };

    document.addEventListener('visibilitychange', handleVisibility);
    window.addEventListener('pageshow', handlePageShow);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility);
      window.removeEventListener('pageshow', handlePageShow);
    };
  }, [authReady, syncing, actors.length]);

  const handleToggleActorAlert = async (actor: TrackedActor) => {
    const next = !actor.alertsEnabled;
    setActors((prev) =>
      prev.map((a) => (a.id === actor.id ? { ...a, alertsEnabled: next } : a))
    );
    if (user) {
      await toggleActorAlertDoc(user.uid, actor.id, next);
    }
    showToast(next ? `Alerts enabled for ${actor.name}.` : `Alerts muted for ${actor.name}.`);
  };

  const handleRemoveActor = async (actor: TrackedActor) => {
    setActors((prev) => prev.filter((a) => a.id !== actor.id));
    setPostsByActor((prev) => {
      const next = { ...prev };
      delete next[actor.id];
      return next;
    });
    if (user) {
      await deleteActorDoc(user.uid, actor.id);
    }
    showToast(`Removed ${actor.name} from watchlist.`);
  };

  const handleRenameActor = async (actor: TrackedActor, newLabel: string) => {
    const cleaned = newLabel.trim().slice(0, 120);
    if (!cleaned) return;
    setActors((prev) =>
      prev.map((a) => (a.id === actor.id ? { ...a, name: cleaned } : a))
    );
    setPostsByActor((prev) => {
      const list = prev[actor.id];
      if (!list) return prev;
      return {
        ...prev,
        [actor.id]: list.map((p) => ({ ...p, actorName: cleaned })),
      };
    });
    setAlerts((prev) =>
      prev.map((al) => (al.actorId === actor.id ? { ...al, actorName: cleaned } : al))
    );
    if (user) {
      try {
        await renameActorDoc(user.uid, actor.id, cleaned);
      } catch {
        showToast('Saved locally, but could not sync the new label right now.');
        return;
      }
    }
    showToast(`Labeled account as "${cleaned}".`);
  };

  const handleTranslateActor = async (actor: TrackedActor): Promise<string> => {
    const sourceText = actor.chineseName || actor.name;
    try {
      const res = await fetch('/api/weibo/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sourceText,
          weiboUid: actor.weiboUid,
        }),
      });
      const data = (await res.json()) as {
        englishName?: string;
        translated?: boolean;
        error?: string;
      };
      if (!res.ok) {
        showToast(data.error || 'Could not translate this account name right now.');
        return '';
      }
      if (data.englishName && data.translated) {
        return data.englishName;
      }
      showToast('No automatic translation found — enter your own English tag below.');
      return actor.name;
    } catch {
      showToast('Could not reach translation service. Enter your own English tag below.');
      return '';
    }
  };

  const handleUpdateSettings = async (patch: Partial<UserSettings>) => {
    setSettings((prev) => ({ ...prev, ...patch }));
    if (user) {
      await updateUserSettings(user.uid, patch);
    }
  };

  const handleRequestBrowserAlerts = async () => {
    if (typeof Notification === 'undefined') {
      showToast('Browser notifications are not available in this browser.');
      return;
    }
    if (Notification.permission === 'granted') {
      await handleUpdateSettings({ browserAlerts: !settings.browserAlerts });
      return;
    }
    const permission = await Notification.requestPermission();
    setNotificationPermission(permission);
    if (permission === 'granted') {
      await handleUpdateSettings({ browserAlerts: true });
      showToast('Browser photo alerts enabled.');
    } else {
      await handleUpdateSettings({ browserAlerts: false });
      showToast('Browser alerts blocked. You can enable them in browser site settings.');
    }
  };

  const handleMarkAlertRead = async (alertId: string, read: boolean) => {
    setAlerts((prev) => prev.map((a) => (a.id === alertId ? { ...a, read } : a)));
    if (user) {
      await markAlertReadDoc(user.uid, alertId, read);
    }
  };

  const handleMarkAllRead = async () => {
    const unread = alerts.filter((a) => !a.read);
    setAlerts((prev) => prev.map((a) => ({ ...a, read: true })));
    setActors((prev) => prev.map((a) => ({ ...a, newPhotoCount: 0 })));
    if (user) {
      await Promise.all([
        ...unread.map((a) => markAlertReadDoc(user.uid, a.id, true)),
        ...actors.filter((a) => a.newPhotoCount > 0).map((a) => clearActorNewCount(user.uid, a.id)),
      ]);
    }
    showToast('All alerts marked read.');
  };

  const handleDeleteAlert = async (alertId: string) => {
    setAlerts((prev) => prev.filter((a) => a.id !== alertId));
    if (user) {
      await deleteAlertDoc(user.uid, alertId);
    }
  };

  const allPosts = useMemo(() => {
    const merged: WeiboPost[] = [];
    for (const actor of actors) {
      const list = postsByActor[actor.id] || [];
      for (const p of list) {
        merged.push(
          p.actorName === actor.name ? p : { ...p, actorName: actor.name }
        );
      }
    }
    return merged.sort((a, b) => comparePostsByDate(a, b, 'desc'));
  }, [actors, postsByActor]);

  const displayAlerts = useMemo(() => {
    const actorMap = new Map(actors.map((a) => [a.id, a.name]));
    return alerts.map((al) => {
      const liveName = actorMap.get(al.actorId);
      return liveName && liveName !== al.actorName ? { ...al, actorName: liveName } : al;
    });
  }, [actors, alerts]);

  const unreadCount = useMemo(
    () => alerts.filter((a) => !a.read).length,
    [alerts]
  );

  // Restore exact open photo viewer & scroll position as soon as cached or synced data is ready
  useEffect(() => {
    const hasCachedContent = allPosts.length > 0 || actors.length > 0;
    if (!hasCachedContent && (!authReady || syncing)) return;

    if (!restoredLightboxRef.current && initialUIState.lightbox && allPosts.length > 0) {
      const saved = initialUIState.lightbox;
      const match = allPosts.find(
        (p) => p.postId === saved.postId && (!saved.actorId || p.actorId === saved.actorId)
      );
      restoredLightboxRef.current = true;
      if (match) {
        lastViewedPostDomIdRef.current = `feed-post-${match.actorId || 'local'}-${match.postId}`;
        const safeIdx = Math.max(0, Math.min(saved.index, Math.max(0, match.photos.length - 1)));
        setLightbox({ post: match, index: safeIdx });
        return;
      }
      patchSavedUIState({ lightbox: null });
    }

    if (!restoredScrollRef.current && (actors.length > 0 || activeTab !== 'feed')) {
      const targetY = initialUIState.scrollYByTab[activeTab];
      if (typeof targetY === 'number' && targetY > 20) {
        restoredScrollRef.current = true;
        window.requestAnimationFrame(() => {
          window.scrollTo({ top: targetY, behavior: 'auto' });
        });
      } else if (allPosts.length > 0 || activeTab !== 'feed') {
        restoredScrollRef.current = true;
      }
    }
  }, [activeTab, actors.length, allPosts, authReady, initialUIState.lightbox, initialUIState.scrollYByTab, syncing]);

  const handleOpenLightbox = useCallback((post: WeiboPost, index: number) => {
    lastViewedPostDomIdRef.current = `feed-post-${post.actorId || 'local'}-${post.postId}`;
    patchSavedUIState({
      scrollYByTab: { [activeTabRef.current]: window.scrollY || 0 },
      lightbox: {
        actorId: post.actorId || '',
        postId: post.postId,
        index,
      },
    });
    setLightbox({ post, index });
  }, []);

  const handleLightboxIndexChange = useCallback((index: number) => {
    const current = readSavedUIState().lightbox;
    if (current) {
      patchSavedUIState({
        lightbox: { ...current, index },
      });
    }
  }, []);

  const handleCloseLightbox = useCallback(() => {
    const postDomId = lastViewedPostDomIdRef.current;
    const savedY = readSavedUIState().scrollYByTab[activeTabRef.current];
    setLightbox(null);
    patchSavedUIState({ lightbox: null });

    window.requestAnimationFrame(() => {
      if (postDomId) {
        const el = document.getElementById(postDomId);
        if (el) {
          el.scrollIntoView({ block: 'center', behavior: 'auto' });
          return;
        }
      }
      if (typeof savedY === 'number' && savedY > 20) {
        window.scrollTo({ top: savedY, behavior: 'auto' });
      }
    });
  }, []);

  return (
    <div className="min-h-screen bg-[#111113] text-[#F4F4F5] flex flex-col">
      {/* Top Bar Contract: 3-zone row on desktop; compact stacked nav row on mobile */}
      <header className="sticky top-0 z-30 bg-[#111113]/95 backdrop-blur-sm border-b border-[#2C2C33] pt-[env(safe-area-inset-top)]">
        <div className="max-w-[1200px] mx-auto px-4 md:px-8 h-14 md:h-16 flex items-center justify-between gap-3 md:gap-8">
          {/* Zone 1: Brand wordmark only */}
          <button
            type="button"
            onClick={() => setActiveTab('feed')}
            className="font-display text-lg md:text-xl font-semibold tracking-tight text-[#F4F4F5] whitespace-nowrap shrink-0 cursor-pointer"
          >
            CDrama Media Lens
          </button>

          {/* Zone 2: Desktop inline nav links */}
          <nav className="hidden md:flex items-center gap-7" aria-label="Primary navigation">
            {([
              { id: 'feed', label: 'Feed' },
              { id: 'tracked', label: 'Tracked' },
              { id: 'discover', label: 'Discover' },
              { id: 'alerts', label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts' },
            ] as const).map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                    active
                      ? 'text-[#F4F4F5] border-[#DC2626]'
                      : 'text-[#A1A1AA] border-transparent hover:text-[#F4F4F5]'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 primary action */}
          <button
            type="button"
            onClick={() => void handleCheckAll()}
            disabled={checkingAll}
            className="px-3.5 md:px-4 py-2 text-xs font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-55"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${checkingAll ? 'animate-spin' : ''}`} />
            {checkingAll
              ? checkProgress && checkProgress.total > 1
                ? `Checking ${checkProgress.done}/${checkProgress.total}...`
                : 'Checking...'
              : 'Check All'}
          </button>
        </div>

        {/* Mobile Navigation Row (4 evenly spaced, fully visible links; keeps sticky total <= 100px) */}
        <nav
          className="md:hidden grid grid-cols-4 border-t border-[#222228] bg-[#111113]"
          aria-label="Mobile navigation"
        >
          {([
            { id: 'feed', label: 'Feed' },
            { id: 'tracked', label: 'Tracked' },
            { id: 'discover', label: 'Discover' },
            { id: 'alerts', label: unreadCount > 0 ? `Alerts (${unreadCount})` : 'Alerts' },
          ] as const).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`h-11 text-[13px] font-medium transition-colors whitespace-nowrap flex items-center justify-center border-b-2 cursor-pointer ${
                  active
                    ? 'text-[#F4F4F5] border-[#DC2626]'
                    : 'text-[#A1A1AA] border-transparent hover:text-[#F4F4F5]'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>
      </header>

      {/* Quiet Workspace Sync & Install Strip (below header, outside Top Bar Contract) */}
      <div className="border-b border-[#222228] bg-[#16161A]">
        <div className="max-w-[1200px] mx-auto px-5 md:px-8 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[#A1A1AA]">
          <div className="flex flex-wrap items-center gap-2">
            <span>
              {!isOnline
                ? 'Offline — showing cached feed'
                : authReady && user
                ? `Synced as ${user.displayName || user.email}`
                : 'Local mode — saved in this browser'}
            </span>
            {syncing && (
              <span className="text-[#8E8E98]">
                {allPosts.length > 0 ? '· Refreshing...' : '· Loading...'}
              </span>
            )}
          </div>

          <div className="flex items-center gap-4">
            <PWAInstallButton />
            {authReady && (
              user ? (
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="font-medium text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center gap-1 whitespace-nowrap cursor-pointer"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Sign out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleSignIn}
                  className="font-medium text-[#F4F4F5] hover:text-[#EF4444] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Cloud className="w-3.5 h-3.5" />
                  Sign in with Google
                </button>
              )
            )}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="flex-1 max-w-[1200px] w-full mx-auto px-5 md:px-8 py-8 md:py-10">
        {activeTab === 'feed' && (
          <FeedView
            actors={actors}
            posts={allPosts}
            alerts={displayAlerts}
            lastGlobalCheck={lastGlobalCheck}
            checkingAll={checkingAll}
            filterMode={feedFilter}
            selectedActorId={feedActorId}
            onFilterModeChange={setFeedFilter}
            onSelectedActorIdChange={setFeedActorId}
            onAddByInput={handleAddByInput}
            onOpenLightbox={handleOpenLightbox}
            onGoToDiscover={() => setActiveTab('discover')}
            onCheckAll={() => void handleCheckAll()}
            onToast={showToast}
          />
        )}

        {activeTab === 'tracked' && (
          <TrackedView
            actors={actors}
            checkingIds={checkingIds}
            onCheckActor={(actor) => void checkSingleActor(actor, false)}
            onToggleAlert={(actor) => void handleToggleActorAlert(actor)}
            onRemoveActor={(actor) => void handleRemoveActor(actor)}
            onRenameActor={handleRenameActor}
            onTranslateActor={handleTranslateActor}
            onAddByInput={handleAddByInput}
            onGoToDiscover={() => setActiveTab('discover')}
          />
        )}

        {activeTab === 'discover' && (
          <DiscoverView
            trackedActors={actors}
            onTrackDiscovery={handleTrackDiscovery}
            onToast={showToast}
          />
        )}

        {activeTab === 'alerts' && (
          <AlertsView
            alerts={displayAlerts}
            settings={settings}
            notificationPermission={notificationPermission}
            onRequestBrowserAlerts={() => void handleRequestBrowserAlerts()}
            onUpdateSettings={(patch) => void handleUpdateSettings(patch)}
            onMarkRead={(id, read) => void handleMarkAlertRead(id, read)}
            onMarkAllRead={() => void handleMarkAllRead()}
            onDeleteAlert={(id) => void handleDeleteAlert(id)}
            onToast={showToast}
          />
        )}
      </main>

      {/* Quiet Editorial Footer */}
      <footer className="border-t border-[#222228] py-6 px-5 md:px-8 pb-[max(1.5rem,env(safe-area-inset-bottom))] mt-auto">
        <div className="max-w-[1200px] mx-auto flex flex-wrap items-center justify-between gap-3 text-xs text-[#8E8E98]">
          <span>CDrama Media Lens — public Weibo photo monitoring without an account.</span>
          <span>Direct feed previews when accessible · public web search fallback</span>
        </div>
      </footer>

      {/* Lightbox Modal */}
      {lightbox && (
        <PhotoLightbox
          post={lightbox.post}
          initialIndex={lightbox.index}
          onClose={handleCloseLightbox}
          onIndexChange={handleLightboxIndexChange}
          onToast={showToast}
        />
      )}

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[max(1.25rem,env(safe-area-inset-bottom))] right-5 z-40 max-w-sm bg-[#232328] border border-[#3F3F46] text-[#F4F4F5] px-4 py-3 rounded-lg shadow-xl text-xs font-medium leading-relaxed"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <CDramaMediaLensApp />
    </ErrorBoundary>
  );
}
