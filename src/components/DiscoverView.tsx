import { Fragment, useState } from 'react';
import { BadgeCheck, Check, ChevronDown, ExternalLink, Languages, Plus, Search } from 'lucide-react';
import type { DiscoveryResult, TrackedActor } from '../types';
import {
  DISCOVERY_CATEGORIES,
  hasChineseText,
  isSafeHttpUrl,
  QUICK_DISCOVER_PROMPTS,
} from '../lib/weiboUtils';

const SPOTLIGHT_ACTOR_URL = '/src/assets/images/actor_portrait_spotlight_1798305249539.jpg';
const BACKSTAGE_ACTRESS_URL = '/src/assets/images/actor_editorial_backstage_1798305249679.jpg';

function compareSortKeysDesc(a?: string, b?: string): number {
  const ka = (a || '').replace(/\D/g, '');
  const kb = (b || '').replace(/\D/g, '');
  if (!ka && !kb) return 0;
  if (!ka) return 1;
  if (!kb) return -1;
  try {
    const ba = BigInt(ka);
    const bb = BigInt(kb);
    if (ba === bb) return 0;
    return bb > ba ? 1 : -1;
  } catch {
    return kb.localeCompare(ka);
  }
}

interface DiscoverViewProps {
  trackedActors: TrackedActor[];
  onTrackDiscovery: (item: DiscoveryResult) => Promise<void>;
  onToast: (msg: string) => void;
}

export function DiscoverView({ trackedActors, onTrackDiscovery, onToast }: DiscoverViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [sortMode, setSortMode] = useState<'recent' | 'default'>('recent');
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [results, setResults] = useState<DiscoveryResult[]>([]);
  const [citations, setCitations] = useState<Array<{ url: string; title?: string }>>([]);
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [nextPage, setNextPage] = useState(1);
  const [activeSearchQuery, setActiveSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState('All');
  const [error, setError] = useState('');
  const [trackingKey, setTrackingKey] = useState<string | null>(null);
  const [translatingUids, setTranslatingUids] = useState<Set<string>>(new Set());
  const [translatingAll, setTranslatingAll] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [newBatchStartUid, setNewBatchStartUid] = useState<string | null>(null);

  const trackedLookup = new Set(
    trackedActors.flatMap((a) =>
      [a.weiboUid, a.name, a.chineseName].filter(Boolean).map((v) => v.toLowerCase())
    )
  );

  const untranslatedCount = results.filter((r) => hasChineseText(r.name)).length;

  const runSearch = async (
    searchQuery: string,
    searchCategory: string,
    options: {
      append?: boolean;
      offset?: number;
      page?: number;
      existingUids?: string[];
      sort?: 'recent' | 'default';
    } = {}
  ) => {
    const isAppend = Boolean(options.append);
    const activeSort = options.sort ?? sortMode;
    if (isAppend) {
      setLoadingMore(true);
    } else {
      setLoading(true);
      setError('');
      setHasSearched(true);
      setActiveSearchQuery(searchQuery);
      setActiveCategory(searchCategory);
      setNewBatchStartUid(null);
    }

    try {
      const res = await fetch('/api/weibo/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQuery.trim() || 'popular actors active on Weibo with recent photo posts',
          category: searchCategory,
          sort: activeSort,
          offset: options.offset ?? 0,
          page: options.page ?? 1,
          excludeUids: options.existingUids ?? [],
        }),
      });
      const data = (await res.json()) as {
        results?: DiscoveryResult[];
        hasMore?: boolean;
        nextOffset?: number;
        nextPage?: number;
        citations?: Array<{ url: string; title?: string }>;
        error?: string;
      };
      if (!res.ok) {
        if (!isAppend) {
          setError(data.error || 'Could not search accounts right now.');
          setResults([]);
          setCitations([]);
          setHasMore(false);
        } else {
          onToast(data.error || 'Could not load more accounts right now.');
        }
        return;
      }

      const incoming = Array.isArray(data.results) ? data.results : [];
      if (isAppend) {
        const existingSet = new Set(options.existingUids ?? []);
        const uniqueIncoming = incoming.filter((r) => !existingSet.has(r.weiboUid));
        const orderedIncoming =
          activeSort === 'recent'
            ? [...uniqueIncoming].sort((a, b) =>
                compareSortKeysDesc(a.lastPostedSortKey, b.lastPostedSortKey)
              )
            : uniqueIncoming;

        if (orderedIncoming.length > 0) {
          setNewBatchStartUid(orderedIncoming[0].weiboUid);
          setResults((prev) => {
            const seen = new Set(prev.map((r) => r.weiboUid));
            const unique = orderedIncoming.filter((r) => !seen.has(r.weiboUid));
            return [...prev, ...unique];
          });
        } else {
          onToast('No more matching accounts found.');
        }
      } else {
        setResults(incoming);
        setNewBatchStartUid(null);
      }

      setCitations(Array.isArray(data.citations) ? data.citations : []);
      setHasMore(Boolean(data.hasMore));
      setNextOffset(typeof data.nextOffset === 'number' ? data.nextOffset : 0);
      setNextPage(typeof data.nextPage === 'number' ? data.nextPage : 2);
    } catch {
      if (!isAppend) {
        setError('Network error while searching public Weibo profiles.');
      } else {
        onToast('Network error while loading more accounts.');
      }
    } finally {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  const handleSortChange = (nextSort: 'recent' | 'default') => {
    setSortMode(nextSort);
    if (hasSearched) {
      if (nextSort === 'recent' && results.length > 0 && results.some((r) => r.lastPostedSortKey)) {
        setNewBatchStartUid(null);
        setResults((prev) =>
          [...prev].sort((a, b) => compareSortKeysDesc(a.lastPostedSortKey, b.lastPostedSortKey))
        );
      } else {
        void runSearch(activeSearchQuery, activeCategory, {
          append: false,
          offset: 0,
          page: 1,
          existingUids: [],
          sort: nextSort,
        });
      }
    }
  };

  const translateSingle = async (item: DiscoveryResult, silent = false): Promise<boolean> => {
    const sourceText = item.chineseName || item.name;
    if (!sourceText) return false;
    setTranslatingUids((prev) => new Set(prev).add(item.weiboUid));
    try {
      const res = await fetch('/api/weibo/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: sourceText,
          weiboUid: item.weiboUid,
        }),
      });
      const data = (await res.json()) as {
        englishName?: string;
        translated?: boolean;
      };
      if (res.ok && data.englishName && data.translated) {
        setResults((prev) =>
          prev.map((r) =>
            r.weiboUid === item.weiboUid ? { ...r, name: data.englishName! } : r
          )
        );
        return true;
      }
      if (!silent) {
        onToast('No automatic translation found — you can add your own English tag after tracking.');
      }
      return false;
    } catch {
      if (!silent) {
        onToast('Could not translate this account name right now.');
      }
      return false;
    } finally {
      setTranslatingUids((prev) => {
        const next = new Set(prev);
        next.delete(item.weiboUid);
        return next;
      });
    }
  };

  const handleTranslateAll = async () => {
    if (translatingAll) return;
    const targets = results.filter((r) => hasChineseText(r.name));
    if (targets.length === 0) return;
    setTranslatingAll(true);
    try {
      const outcomes = await Promise.all(targets.map((item) => translateSingle(item, true)));
      const successCount = outcomes.filter(Boolean).length;
      onToast(
        successCount > 0
          ? `Translated ${successCount} account name${successCount === 1 ? '' : 's'}.`
          : 'Could not translate those names right now.'
      );
    } finally {
      setTranslatingAll(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const isSpecific = query.trim().length > 0;
    const nextSort = isSpecific ? 'default' : 'recent';
    setSortMode(nextSort);
    void runSearch(query, category, {
      append: false,
      offset: 0,
      page: 1,
      existingUids: [],
      sort: nextSort,
    });
  };

  const handleLoadMore = () => {
    if (loadingMore || !hasMore) return;
    void runSearch(activeSearchQuery, activeCategory, {
      append: true,
      offset: nextOffset,
      page: nextPage,
      existingUids: results.map((r) => r.weiboUid),
    });
  };

  const handleTrack = async (item: DiscoveryResult) => {
    const key = `${item.name}_${item.weiboUid}`;
    setTrackingKey(key);
    try {
      await onTrackDiscovery(item);
      onToast(`Tracking ${item.name} and checking latest updates.`);
    } finally {
      setTrackingKey(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Search Header */}
      <section className="space-y-5">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-balance text-[#F4F4F5]">
            Discover actors &amp; official shows
          </h1>
          <p className="text-sm text-[#A1A1AA] leading-relaxed">
            Browse accounts sorted by their latest Weibo photo updates, translate Chinese titles in one tap, or search any actor, studio, or drama title.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5 max-w-3xl">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#8E8E98] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search actor, drama title, studio, or Chinese name..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-[#1A1A1E] text-[#F4F4F5] placeholder-[#71717A] border border-[#2C2C33] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#9333EA]/30 focus:border-[#9333EA]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 text-sm font-medium bg-[#9333EA] hover:bg-[#7E22CE] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Searching...' : 'Find Accounts'}
          </button>
        </form>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#1A1A1E] border border-[#2C2C33] rounded-lg w-fit">
          {DISCOVERY_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                setQuery('');
                setSortMode('recent');
                void runSearch('', cat, {
                  append: false,
                  offset: 0,
                  page: 1,
                  existingUids: [],
                  sort: 'recent',
                });
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                category === cat ? 'bg-[#2C2C33] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div className="bg-[#2A1618] border border-[#5C2025] rounded-xl p-4 text-sm text-[#FCA5A5]">
          {error}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-5 space-y-3 animate-pulse">
              <div className="h-5 w-2/3 bg-[#232328] rounded" />
              <div className="h-3 w-1/2 bg-[#232328] rounded" />
              <div className="h-12 w-full bg-[#232328] rounded" />
              <div className="h-8 w-28 bg-[#232328] rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {/* Empty Search Result State */}
      {!loading && hasSearched && !error && results.length === 0 && (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-8 text-center space-y-2">
          <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">No matching accounts found</h2>
          <p className="text-sm text-[#A1A1AA] max-w-md mx-auto">
            Try adding &ldquo;official&rdquo; or &ldquo;drama&rdquo; after a show title, searching its Chinese name (for example &ldquo;长月烬明&rdquo;), or pasting a direct Weibo profile URL into Feed or Tracked.
          </p>
        </div>
      )}

      {/* Live Search & Category Results */}
      {!loading && results.length > 0 && (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#2C2C33] pb-3">
            <div className="flex flex-wrap items-baseline gap-2.5">
              <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">
                {activeSearchQuery.trim()
                  ? `Results for “${activeSearchQuery.trim()}”`
                  : activeCategory === 'All'
                  ? 'Suggested accounts'
                  : activeCategory}
              </h2>
              <span className="text-xs text-[#8E8E98] font-mono-tabular">
                {results.length} shown
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {untranslatedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleTranslateAll()}
                  disabled={translatingAll}
                  className="px-3 py-1.5 text-xs font-medium bg-[#1A1A1E] border border-[#2C2C33] hover:border-[#F4F4F5] text-[#F4F4F5] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-55"
                >
                  <Languages className="w-3.5 h-3.5" />
                  {translatingAll ? 'Translating...' : `Translate all (${untranslatedCount})`}
                </button>
              )}

              <div className="flex items-center gap-1 p-0.5 bg-[#1A1A1E] border border-[#2C2C33] rounded-lg">
                <button
                  type="button"
                  onClick={() => handleSortChange('recent')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    sortMode === 'recent'
                      ? 'bg-[#2C2C33] text-[#F4F4F5]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  Recent updates
                </button>
                <button
                  type="button"
                  onClick={() => handleSortChange('default')}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    sortMode === 'default'
                      ? 'bg-[#2C2C33] text-[#F4F4F5]'
                      : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
                  }`}
                >
                  Best match
                </button>
              </div>
            </div>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {(() => {
              const newBatchStartIndex = newBatchStartUid
                ? results.findIndex((r) => r.weiboUid === newBatchStartUid)
                : -1;
              return results.map((item, idx) => {
                const key = `${item.weiboUid}`;
                const isTranslating = translatingUids.has(item.weiboUid);
                const needsTranslation = hasChineseText(item.name);
                const isNewBatchStart = newBatchStartIndex >= 0 && idx === newBatchStartIndex;
                const isInNewBatch = newBatchStartIndex >= 0 && idx >= newBatchStartIndex;
                const isTracked =
                  trackedLookup.has(item.weiboUid.toLowerCase()) ||
                  trackedLookup.has(item.name.toLowerCase()) ||
                  (Boolean(item.chineseName) && trackedLookup.has(item.chineseName.toLowerCase()));
                return (
                  <Fragment key={key}>
                    {isNewBatchStart && (
                      <div className="sm:col-span-2 lg:col-span-3 flex items-center gap-3 pt-2">
                        <div className="h-px flex-1 bg-[#2C2C33]" />
                        <span className="text-xs text-[#A1A1AA] whitespace-nowrap font-mono-tabular">
                          Newly loaded ({results.length - idx})
                        </span>
                        <div className="h-px flex-1 bg-[#2C2C33]" />
                      </div>
                    )}
                    <article
                      className={`bg-[#1A1A1E] border rounded-xl p-5 flex flex-col justify-between gap-4 ${
                        isInNewBatch ? 'border-[#3F3F46]' : 'border-[#2C2C33]'
                      }`}
                    >
                  <div className="space-y-2.5">
                    <div>
                      <div className="flex items-start gap-1.5">
                        <h3 className="font-display text-lg font-semibold leading-snug text-[#F4F4F5] min-w-0">
                          {item.name}
                        </h3>
                        {item.verifiedType === 'blue' && (
                          <BadgeCheck
                            className="w-4 h-4 text-[#60A5FA] shrink-0 mt-1"
                            aria-label="Official verified page"
                          />
                        )}
                      </div>
                      <div className="text-xs text-[#8E8E98] flex flex-wrap items-center gap-1.5 mt-0.5">
                        {item.chineseName && item.chineseName !== item.name && (
                          <>
                            <span className="truncate max-w-[160px]">{item.chineseName}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{item.category}</span>
                        {item.followersText && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular">{item.followersText} followers</span>
                          </>
                        )}
                        {item.lastPostedAt && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono-tabular text-[#D4D4D8]">
                              Updated {item.lastPostedAt}
                            </span>
                          </>
                        )}
                      </div>

                      {needsTranslation && (
                        <button
                          type="button"
                          onClick={() => void translateSingle(item)}
                          disabled={isTranslating}
                          className="mt-2 text-xs font-medium text-[#C084FC] hover:text-[#D8B4FE] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Languages className="w-3.5 h-3.5" />
                          {isTranslating ? 'Translating...' : 'Translate name'}
                        </button>
                      )}
                    </div>

                    <p className="text-sm text-[#A1A1AA] leading-relaxed line-clamp-3">
                      {item.description}
                    </p>

                    {item.recentNote && (
                      <p className="text-xs text-[#8E8E98] leading-relaxed pt-2 border-t border-[#222228]">
                        {item.recentNote}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleTrack(item)}
                      disabled={isTracked || trackingKey === `${item.name}_${item.weiboUid}`}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        isTracked
                          ? 'bg-[#232328] text-[#A1A1AA] cursor-default'
                          : 'bg-[#F4F4F5] hover:bg-white text-[#111113] disabled:opacity-60'
                      }`}
                    >
                      {isTracked ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          Tracking
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5" />
                          {trackingKey === `${item.name}_${item.weiboUid}` ? 'Adding...' : 'Track Account'}
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      {isSafeHttpUrl(item.profileUrl) && (
                        <a
                          href={item.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#A1A1AA] hover:text-[#F4F4F5] flex items-center gap-1 whitespace-nowrap"
                        >
                          Weibo
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                    </div>
                  </article>
                </Fragment>
              );
            });
            })()}
          </div>

          {hasMore && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={handleLoadMore}
                disabled={loadingMore}
                className="px-5 py-2.5 text-sm font-medium bg-[#1A1A1E] border border-[#2C2C33] hover:border-[#F4F4F5] text-[#F4F4F5] rounded-lg transition-colors flex items-center gap-2 cursor-pointer disabled:opacity-55"
              >
                <ChevronDown className="w-4 h-4" />
                {loadingMore
                  ? 'Loading more accounts...'
                  : activeSearchQuery.trim()
                  ? 'Load more results'
                  : `Show more in ${activeCategory}`}
              </button>
            </div>
          )}

          {citations.length > 0 && (
            <div className="pt-4 border-t border-[#2C2C33] space-y-2">
              <div className="text-xs font-medium text-[#8E8E98]">Verified web sources</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {citations.map((c) => (
                  <a
                    key={c.url}
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#A1A1AA] hover:text-[#C084FC] underline underline-offset-4 truncate max-w-[320px]"
                  >
                    {c.title || c.url}
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Curated Editorial Entry Spotlights (Before searching) */}
      {!loading && !hasSearched && (
        <section className="grid md:grid-cols-2 gap-6">
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('Official Shows');
              void runSearch('', 'Official Shows', { append: false, offset: 0, page: 1, existingUids: [] });
            }}
            className="group text-left bg-[#1A1A1E] border border-[#2C2C33] rounded-xl overflow-hidden flex flex-col sm:flex-row cursor-pointer hover:border-[#3F3F46] transition-colors"
          >
            <div className="sm:w-44 h-52 sm:h-auto shrink-0 overflow-hidden bg-[#232328]">
              <img
                src={SPOTLIGHT_ACTOR_URL}
                alt="Editorial portrait of an East Asian film actor in minimalist gallery columns"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </div>
            <div className="p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-[#8E8E98]">Featured collection · Official Dramas</div>
                <h2 className="font-display text-2xl font-semibold leading-tight text-[#F4F4F5]">
                  Official show pages
                </h2>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  Browse official C-drama Weibo feeds sorted by their latest photo updates, with one-tap English translation.
                </p>
              </div>
              <span className="text-xs font-medium text-[#C084FC] group-hover:underline underline-offset-4">
                Browse active shows
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              setQuery('');
              setCategory('Official Studios');
              void runSearch('', 'Official Studios', { append: false, offset: 0, page: 1, existingUids: [] });
            }}
            className="group text-left bg-[#1A1A1E] border border-[#2C2C33] rounded-xl overflow-hidden flex flex-col sm:flex-row cursor-pointer hover:border-[#3F3F46] transition-colors"
          >
            <div className="sm:w-44 h-52 sm:h-auto shrink-0 overflow-hidden bg-[#232328]">
              <img
                src={BACKSTAGE_ACTRESS_URL}
                alt="Editorial backstage portrait of an actress seated beside studio windows"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </div>
            <div className="p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-[#8E8E98]">Featured collection · Actors &amp; Studios</div>
                <h2 className="font-display text-2xl font-semibold leading-tight text-[#F4F4F5]">
                  Actors &amp; studio feeds
                </h2>
                <p className="text-sm text-[#A1A1AA] leading-relaxed">
                  Browse verified actor and studio pages ranked by who posted most recently, with magazine covers and shoots.
                </p>
              </div>
              <span className="text-xs font-medium text-[#C084FC] group-hover:underline underline-offset-4">
                Explore active studios
              </span>
            </div>
          </button>
        </section>
      )}

      {/* Quick Start Search Prompts */}
      {!loading && !hasSearched && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <span className="text-xs text-[#8E8E98] mr-1">Quick searches:</span>
          {QUICK_DISCOVER_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setQuery('');
                setCategory(item.category);
                void runSearch('', item.category, { append: false, offset: 0, page: 1, existingUids: [] });
              }}
              className="px-3 py-1.5 text-xs font-medium bg-[#1A1A1E] border border-[#2C2C33] hover:border-[#F4F4F5] text-[#F4F4F5] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
