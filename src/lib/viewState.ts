export type NavTab = 'feed' | 'tracked' | 'discover' | 'alerts';
export type FeedFilterMode = 'all' | 'new' | 'photos';

export interface SavedLightboxRef {
  actorId: string;
  postId: string;
  index: number;
}

export interface SavedUIState {
  activeTab: NavTab;
  feedFilter: FeedFilterMode;
  feedActorId: string;
  scrollYByTab: Partial<Record<NavTab, number>>;
  lightbox: SavedLightboxRef | null;
}

const UI_STATE_KEY = 'cdrama_media_lens_ui_v1';

const DEFAULT_UI_STATE: SavedUIState = {
  activeTab: 'feed',
  feedFilter: 'all',
  feedActorId: 'all',
  scrollYByTab: {},
  lightbox: null,
};

export function readSavedUIState(): SavedUIState {
  try {
    const raw = window.localStorage.getItem(UI_STATE_KEY);
    if (!raw) return DEFAULT_UI_STATE;
    const parsed = JSON.parse(raw) as Partial<SavedUIState>;
    if (!parsed || typeof parsed !== 'object') return DEFAULT_UI_STATE;

    const validTab: NavTab =
      parsed.activeTab === 'feed' ||
      parsed.activeTab === 'tracked' ||
      parsed.activeTab === 'discover' ||
      parsed.activeTab === 'alerts'
        ? parsed.activeTab
        : 'feed';

    const validFilter: FeedFilterMode =
      parsed.feedFilter === 'all' ||
      parsed.feedFilter === 'new' ||
      parsed.feedFilter === 'photos'
        ? parsed.feedFilter
        : 'all';

    const validLightbox: SavedLightboxRef | null =
      parsed.lightbox &&
      typeof parsed.lightbox === 'object' &&
      typeof parsed.lightbox.postId === 'string' &&
      typeof parsed.lightbox.actorId === 'string' &&
      typeof parsed.lightbox.index === 'number' &&
      Number.isFinite(parsed.lightbox.index)
        ? {
            actorId: parsed.lightbox.actorId,
            postId: parsed.lightbox.postId,
            index: Math.max(0, Math.floor(parsed.lightbox.index)),
          }
        : null;

    return {
      activeTab: validTab,
      feedFilter: validFilter,
      feedActorId: typeof parsed.feedActorId === 'string' && parsed.feedActorId ? parsed.feedActorId : 'all',
      scrollYByTab:
        parsed.scrollYByTab && typeof parsed.scrollYByTab === 'object'
          ? parsed.scrollYByTab
          : {},
      lightbox: validLightbox,
    };
  } catch {
    return DEFAULT_UI_STATE;
  }
}

export function writeSavedUIState(next: SavedUIState): void {
  try {
    window.localStorage.setItem(UI_STATE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
}

export function patchSavedUIState(patch: Partial<SavedUIState>): void {
  const current = readSavedUIState();
  writeSavedUIState({
    ...current,
    ...patch,
    scrollYByTab: patch.scrollYByTab
      ? { ...current.scrollYByTab, ...patch.scrollYByTab }
      : current.scrollYByTab,
  });
}
