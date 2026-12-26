import { useState } from 'react';
import { Check, ExternalLink, Plus, Search } from 'lucide-react';
import type { DiscoveryResult, TrackedActor } from '../types';
import { DISCOVERY_CATEGORIES, isSafeHttpUrl, QUICK_DISCOVER_PROMPTS } from '../lib/weiboUtils';

const SPOTLIGHT_ACTOR_URL = '/src/assets/images/actor_portrait_spotlight_1798305249539.jpg';
const BACKSTAGE_ACTRESS_URL = '/src/assets/images/actor_editorial_backstage_1798305249679.jpg';

interface DiscoverViewProps {
  trackedActors: TrackedActor[];
  onTrackDiscovery: (item: DiscoveryResult) => Promise<void>;
  onToast: (msg: string) => void;
}

export function DiscoverView({ trackedActors, onTrackDiscovery, onToast }: DiscoverViewProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<DiscoveryResult[]>([]);
  const [citations, setCitations] = useState<Array<{ url: string; title?: string }>>([]);
  const [error, setError] = useState('');
  const [trackingKey, setTrackingKey] = useState<string | null>(null);
  const [hasSearched, setHasSearched] = useState(false);

  const trackedLookup = new Set(
    trackedActors.flatMap((a) => [a.weiboUid.toLowerCase(), a.name.toLowerCase()])
  );

  const runSearch = async (searchQuery: string, searchCategory: string) => {
    setLoading(true);
    setError('');
    setHasSearched(true);
    try {
      const res = await fetch('/api/weibo/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: searchQuery.trim() || 'popular actors active on Weibo with recent photo posts',
          category: searchCategory,
        }),
      });
      const data = (await res.json()) as {
        results?: DiscoveryResult[];
        citations?: Array<{ url: string; title?: string }>;
        error?: string;
      };
      if (!res.ok) {
        setError(data.error || 'Could not search accounts right now.');
        setResults([]);
        setCitations([]);
        return;
      }
      setResults(Array.isArray(data.results) ? data.results : []);
      setCitations(Array.isArray(data.citations) ? data.citations : []);
    } catch {
      setError('Network error while searching public Weibo profiles.');
    } finally {
      setLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runSearch(query, category);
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
          <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">
            Discover public actor pages
          </h1>
          <p className="text-sm text-[#57534E] leading-relaxed">
            Search by actor name, drama title, film festival, or studio name to find verified public Weibo accounts to monitor.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5 max-w-3xl">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-[#78716C] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search actor name, Chinese name, drama title, or studio..."
              className="w-full pl-10 pr-4 py-2.5 text-sm bg-white border border-[#E5E5E0] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#C81E1E]/20 focus:border-[#C81E1E]"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 text-sm font-medium bg-[#C81E1E] hover:bg-[#A81818] text-white rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-60"
          >
            {loading ? 'Searching...' : 'Find Accounts'}
          </button>
        </form>

        {/* Category Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1 p-1 bg-[#F3F3EF] rounded-lg w-fit">
          {DISCOVERY_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => {
                setCategory(cat);
                void runSearch(query, cat);
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                category === cat ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E] hover:text-[#18181B]'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>
      </section>

      {/* Error State */}
      {error && (
        <div className="bg-white border border-[#FECACA] rounded-xl p-4 text-sm text-[#991B1B]">
          {error}
        </div>
      )}

      {/* Loading Skeleton */}
      {loading && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="bg-white border border-[#E5E5E0] rounded-xl p-5 space-y-3 animate-pulse">
              <div className="h-5 w-2/3 bg-[#F3F3EF] rounded" />
              <div className="h-3 w-1/2 bg-[#F3F3EF] rounded" />
              <div className="h-12 w-full bg-[#F3F3EF] rounded" />
              <div className="h-8 w-28 bg-[#F3F3EF] rounded-lg" />
            </div>
          ))}
        </div>
      )}

      {/* Live Search Results */}
      {!loading && results.length > 0 && (
        <div className="space-y-5">
          <div className="flex items-center justify-between border-b border-[#E5E5E0] pb-2">
            <h2 className="font-display text-xl font-semibold">Suggested accounts</h2>
            <span className="text-xs text-[#78716C] font-mono-tabular">
              {results.length} found
            </span>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {results.map((item) => {
              const key = `${item.name}_${item.weiboUid}`;
              const isTracked =
                trackedLookup.has(item.weiboUid.toLowerCase()) ||
                trackedLookup.has(item.name.toLowerCase());
              return (
                <article
                  key={key}
                  className="bg-white border border-[#E5E5E0] rounded-xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-2.5">
                    <div>
                      <h3 className="font-display text-lg font-semibold leading-snug">
                        {item.name}
                      </h3>
                      <div className="text-xs text-[#78716C] flex flex-wrap items-center gap-1.5 mt-0.5">
                        {item.chineseName && item.chineseName !== item.name && (
                          <>
                            <span>{item.chineseName}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span>{item.category}</span>
                      </div>
                    </div>

                    <p className="text-sm text-[#57534E] leading-relaxed">
                      {item.description}
                    </p>

                    {item.recentNote && (
                      <p className="text-xs text-[#78716C] leading-relaxed pt-2 border-t border-[#F0EFEA]">
                        {item.recentNote}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => handleTrack(item)}
                      disabled={isTracked || trackingKey === key}
                      className={`px-3.5 py-2 text-xs font-medium rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                        isTracked
                          ? 'bg-[#F3F3EF] text-[#57534E] cursor-default'
                          : 'bg-[#18181B] hover:bg-[#27272A] text-white disabled:opacity-60'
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
                          {trackingKey === key ? 'Adding...' : 'Track Account'}
                        </>
                      )}
                    </button>

                    <div className="flex items-center gap-2">
                      {isSafeHttpUrl(item.profileUrl) && (
                        <a
                          href={item.profileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-[#57534E] hover:text-[#18181B] flex items-center gap-1 whitespace-nowrap"
                        >
                          Weibo
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>

          {citations.length > 0 && (
            <div className="pt-4 border-t border-[#E5E5E0] space-y-2">
              <div className="text-xs font-medium text-[#78716C]">Verified web sources</div>
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-xs">
                {citations.map((c) => (
                  <a
                    key={c.url}
                    href={c.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-[#57534E] hover:text-[#C81E1E] underline underline-offset-4 truncate max-w-[260px]"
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
              const prompt = QUICK_DISCOVER_PROMPTS[0];
              setQuery(prompt.query);
              setCategory(prompt.category);
              void runSearch(prompt.query, prompt.category);
            }}
            className="group text-left bg-white border border-[#E5E5E0] rounded-xl overflow-hidden flex flex-col sm:flex-row cursor-pointer hover:border-[#D6D3CD] transition-colors"
          >
            <div className="sm:w-44 h-52 sm:h-auto shrink-0 overflow-hidden bg-[#EFECE6]">
              <img
                src={SPOTLIGHT_ACTOR_URL}
                alt="Editorial portrait of an East Asian film actor in minimalist gallery columns"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </div>
            <div className="p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-[#78716C]">Featured collection · C-Drama & Film</div>
                <h2 className="font-display text-2xl font-semibold leading-tight">
                  Leading drama actors
                </h2>
                <p className="text-sm text-[#57534E] leading-relaxed">
                  Find active public Weibo pages for popular television and film leads posting stills and event shoots.
                </p>
              </div>
              <span className="text-xs font-medium text-[#C81E1E] group-hover:underline underline-offset-4">
                Browse live suggestions
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={() => {
              const prompt = QUICK_DISCOVER_PROMPTS[2];
              setQuery(prompt.query);
              setCategory(prompt.category);
              void runSearch(prompt.query, prompt.category);
            }}
            className="group text-left bg-white border border-[#E5E5E0] rounded-xl overflow-hidden flex flex-col sm:flex-row cursor-pointer hover:border-[#D6D3CD] transition-colors"
          >
            <div className="sm:w-44 h-52 sm:h-auto shrink-0 overflow-hidden bg-[#EFECE6]">
              <img
                src={BACKSTAGE_ACTRESS_URL}
                alt="Editorial backstage portrait of an actress seated beside studio windows"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
              />
            </div>
            <div className="p-6 flex flex-col justify-between gap-4">
              <div className="space-y-1.5">
                <div className="text-xs text-[#78716C]">Featured collection · Editorial & Studio</div>
                <h2 className="font-display text-2xl font-semibold leading-tight">
                  Fashion & studio feeds
                </h2>
                <p className="text-sm text-[#57534E] leading-relaxed">
                  Official actor studios often publish the highest-resolution magazine covers and behind-the-scenes portraits.
                </p>
              </div>
              <span className="text-xs font-medium text-[#C81E1E] group-hover:underline underline-offset-4">
                Explore editorial accounts
              </span>
            </div>
          </button>
        </section>
      )}

      {/* Quick Start Search Prompts */}
      {!loading && !hasSearched && (
        <div className="flex flex-wrap items-center gap-2 pt-2">
          <span className="text-xs text-[#78716C] mr-1">Quick searches:</span>
          {QUICK_DISCOVER_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setQuery(item.query);
                setCategory(item.category);
                void runSearch(item.query, item.category);
              }}
              className="px-3 py-1.5 text-xs font-medium bg-white border border-[#E5E5E0] hover:border-[#18181B] text-[#18181B] rounded-lg transition-colors whitespace-nowrap cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
