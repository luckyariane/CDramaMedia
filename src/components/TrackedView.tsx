import { useMemo, useState } from 'react';
import {
  Bell,
  BellOff,
  Check,
  ExternalLink,
  Languages,
  LayoutGrid,
  List,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import type { TrackedActor } from '../types';
import {
  formatRelativeTime,
  getInitials,
  getProxyImageUrl,
  hasChineseText,
  isSafeHttpUrl,
} from '../lib/weiboUtils';

interface TrackedViewProps {
  actors: TrackedActor[];
  checkingIds: Set<string>;
  onCheckActor: (actor: TrackedActor) => void;
  onToggleAlert: (actor: TrackedActor) => void;
  onRemoveActor: (actor: TrackedActor) => void;
  onRenameActor: (actor: TrackedActor, newLabel: string) => Promise<void>;
  onTranslateActor: (actor: TrackedActor) => Promise<string>;
  onAddByInput: (input: string) => Promise<void>;
  onGoToDiscover: () => void;
}

export function TrackedView({
  actors,
  checkingIds,
  onCheckActor,
  onToggleAlert,
  onRemoveActor,
  onRenameActor,
  onTranslateActor,
  onAddByInput,
  onGoToDiscover,
}: TrackedViewProps) {
  const [viewMode, setViewMode] = useState<'grid' | 'list'>('grid');
  const [inputUrl, setInputUrl] = useState('');
  const [adding, setAdding] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState('');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [translatingId, setTranslatingId] = useState<string | null>(null);

  const sortedActors = useMemo(
    () =>
      [...actors].sort((a, b) =>
        (a.name || '').localeCompare(b.name || '', undefined, { sensitivity: 'base' })
      ),
    [actors]
  );

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inputUrl.trim() || adding) return;
    setAdding(true);
    try {
      await onAddByInput(inputUrl.trim());
      setInputUrl('');
    } finally {
      setAdding(false);
    }
  };

  const startEditing = (actor: TrackedActor) => {
    setEditingId(actor.id);
    setDraftLabel(actor.name);
  };

  const cancelEditing = () => {
    setEditingId(null);
    setDraftLabel('');
  };

  const handleSaveLabel = async (actor: TrackedActor) => {
    const cleaned = draftLabel.trim();
    if (!cleaned || savingId === actor.id) return;
    setSavingId(actor.id);
    try {
      await onRenameActor(actor, cleaned);
      setEditingId(null);
      setDraftLabel('');
    } finally {
      setSavingId(null);
    }
  };

  const handleTranslate = async (actor: TrackedActor) => {
    if (translatingId === actor.id) return;
    setTranslatingId(actor.id);
    try {
      const translated = await onTranslateActor(actor);
      if (translated) {
        if (editingId === actor.id) {
          setDraftLabel(translated);
        } else {
          setEditingId(actor.id);
          setDraftLabel(translated);
        }
      }
    } finally {
      setTranslatingId(null);
    }
  };

  const renderInlineEditor = (actor: TrackedActor) => {
    const isSaving = savingId === actor.id;
    const isTranslating = translatingId === actor.id;
    const sourceHandle = actor.chineseName || actor.name;

    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSaveLabel(actor);
        }}
        className="space-y-2.5 pt-1"
      >
        <div className="space-y-1">
          <label className="block text-[11px] font-medium text-[#A1A1AA]">
            English name or tag
          </label>
          <input
            type="text"
            value={draftLabel}
            onChange={(e) => setDraftLabel(e.target.value)}
            maxLength={120}
            placeholder="e.g. Luo Yunxi Studio"
            autoFocus
            className="w-full px-3 py-1.5 text-sm bg-[#111113] text-[#F4F4F5] placeholder-[#71717A] border border-[#3F3F46] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#9333EA]/30 focus:border-[#9333EA]"
          />
          {hasChineseText(sourceHandle) && (
            <p className="text-[11px] text-[#8E8E98] truncate">
              Original Weibo handle: {sourceHandle}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="submit"
            disabled={isSaving || !draftLabel.trim()}
            className="px-2.5 py-1.5 text-xs font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-md flex items-center gap-1 cursor-pointer disabled:opacity-50"
          >
            <Check className="w-3.5 h-3.5" />
            {isSaving ? 'Saving...' : 'Save'}
          </button>
          {hasChineseText(sourceHandle) && (
            <button
              type="button"
              onClick={() => void handleTranslate(actor)}
              disabled={isTranslating}
              className="px-2.5 py-1.5 text-xs font-medium bg-[#232328] hover:bg-[#2C2C33] text-[#F4F4F5] rounded-md flex items-center gap-1 cursor-pointer disabled:opacity-50"
            >
              <Languages className="w-3.5 h-3.5" />
              {isTranslating ? 'Translating...' : 'Translate'}
            </button>
          )}
          <button
            type="button"
            onClick={cancelEditing}
            className="px-2 py-1.5 text-xs font-medium text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-md flex items-center gap-1 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
            Cancel
          </button>
        </div>
      </form>
    );
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6">
        <div className="space-y-1.5">
          <h1 className="font-display text-3xl font-semibold tracking-tight text-balance text-[#F4F4F5]">
            Tracked accounts
          </h1>
          <p className="text-sm text-[#A1A1AA]">
            Monitor public Weibo actor pages by link or UID, and auto-translate or add your own English label to any account.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2 w-full lg:w-auto lg:min-w-[440px]">
          <input
            type="text"
            value={inputUrl}
            onChange={(e) => setInputUrl(e.target.value)}
            placeholder="Paste weibo.com/u/... URL, UID, or actor name"
            className="flex-1 min-w-0 px-3.5 py-2.5 text-sm bg-[#1A1A1E] text-[#F4F4F5] placeholder-[#71717A] border border-[#2C2C33] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#9333EA]/30 focus:border-[#9333EA]"
          />
          <button
            type="submit"
            disabled={adding || !inputUrl.trim()}
            className="px-4 py-2.5 text-sm font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-lg transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            {adding ? 'Adding...' : 'Add & Check'}
          </button>
        </form>
      </div>

      {/* View Switch Toolbar */}
      {actors.length > 0 && (
        <div className="flex items-center justify-between gap-4 border-b border-[#2C2C33] pb-3">
          <div className="text-xs text-[#8E8E98] font-mono-tabular">
            {actors.length} tracked account{actors.length === 1 ? '' : 's'}
          </div>
          <div className="flex items-center gap-1 p-1 bg-[#1A1A1E] border border-[#2C2C33] rounded-lg">
            <button
              type="button"
              onClick={() => setViewMode('grid')}
              aria-label="Grid view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'grid' ? 'bg-[#2C2C33] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              <LayoutGrid className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              aria-label="List view"
              className={`p-1.5 rounded-md transition-colors cursor-pointer ${
                viewMode === 'list' ? 'bg-[#2C2C33] text-[#F4F4F5]' : 'text-[#A1A1AA] hover:text-[#F4F4F5]'
              }`}
            >
              <List className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {actors.length === 0 ? (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-10 text-center space-y-4">
          <h2 className="font-display text-xl font-semibold text-[#F4F4F5]">Your watchlist is empty</h2>
          <p className="text-sm text-[#A1A1AA] max-w-md mx-auto">
            Paste a direct Weibo link above, or browse popular actors to start checking for new photo posts.
          </p>
          <button
            type="button"
            onClick={onGoToDiscover}
            className="px-4 py-2 text-sm font-medium bg-[#9333EA] hover:bg-[#7E22CE] text-white rounded-lg transition-colors cursor-pointer"
          >
            Discover actors
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {sortedActors.map((actor) => {
            const isChecking = checkingIds.has(actor.id);
            const isEditing = editingId === actor.id;
            const needsEnglishLabel = hasChineseText(actor.name);
            const avatarSrc = actor.avatarUrl ? getProxyImageUrl(actor.avatarUrl) : '';
            return (
              <article
                key={actor.id}
                className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl p-5 flex flex-col justify-between gap-5"
              >
                <div className="space-y-4">
                  <div className="flex items-start gap-3.5">
                    {avatarSrc ? (
                      <img
                        src={avatarSrc}
                        alt={actor.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-full object-cover shrink-0 bg-[#232328]"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-[#232328] text-[#F4F4F5] shrink-0 flex items-center justify-center font-display text-base font-semibold">
                        {getInitials(actor.name)}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h2 className="font-display text-lg font-semibold leading-snug truncate text-[#F4F4F5]">
                        {actor.name}
                      </h2>
                      <div className="text-xs text-[#8E8E98] flex flex-wrap items-center gap-1.5 mt-0.5">
                        {actor.chineseName && actor.chineseName !== actor.name && (
                          <>
                            <span className="truncate max-w-[140px]">{actor.chineseName}</span>
                            <span aria-hidden="true">·</span>
                          </>
                        )}
                        <span className="font-mono-tabular">UID {actor.weiboUid}</span>
                      </div>
                      {!isEditing && needsEnglishLabel && (
                        <button
                          type="button"
                          onClick={() => void handleTranslate(actor)}
                          disabled={translatingId === actor.id}
                          className="mt-2 text-[11px] font-medium text-[#C084FC] hover:text-[#D8B4FE] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          <Languages className="w-3 h-3" />
                          {translatingId === actor.id ? 'Translating...' : 'Translate / add English tag'}
                        </button>
                      )}
                    </div>
                  </div>

                  {isEditing ? (
                    renderInlineEditor(actor)
                  ) : (
                    actor.verifiedReason && (
                      <p className="text-xs text-[#A1A1AA] leading-relaxed line-clamp-2">
                        {actor.verifiedReason}
                      </p>
                    )
                  )}

                  <div className="text-xs text-[#8E8E98] flex flex-wrap items-center gap-2 font-mono-tabular pt-3 border-t border-[#222228]">
                    <span>
                      {actor.sourceMode === 'direct'
                        ? 'Direct feed'
                        : actor.sourceMode === 'web_index'
                        ? 'Web index'
                        : 'Pending'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatRelativeTime(actor.lastCheckedAt)}</span>
                    {actor.newPhotoCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#C084FC] font-medium">
                          {actor.newPhotoCount} new
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onCheckActor(actor)}
                    disabled={isChecking}
                    className="px-3 py-1.5 text-xs font-medium bg-[#232328] hover:bg-[#2C2C33] text-[#F4F4F5] rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                    {isChecking ? 'Checking...' : 'Check now'}
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => (isEditing ? cancelEditing() : startEditing(actor))}
                      aria-label="Edit English label"
                      title="Edit English label"
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        isEditing
                          ? 'text-[#F4F4F5] bg-[#2C2C33]'
                          : 'text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328]'
                      }`}
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleAlert(actor)}
                      aria-label={actor.alertsEnabled ? 'Mute alerts' : 'Enable alerts'}
                      title={actor.alertsEnabled ? 'Alerts on' : 'Alerts muted'}
                      className={`p-2 rounded-lg transition-colors cursor-pointer ${
                        actor.alertsEnabled
                          ? 'text-[#F4F4F5] hover:bg-[#232328]'
                          : 'text-[#71717A] hover:bg-[#232328]'
                      }`}
                    >
                      {actor.alertsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                    </button>
                    {isSafeHttpUrl(actor.profileUrl) && (
                      <a
                        href={actor.profileUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        title="Open Weibo page"
                        className="p-2 text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-lg transition-colors"
                      >
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => onRemoveActor(actor)}
                      title="Remove actor"
                      className="p-2 text-[#8E8E98] hover:text-[#EF4444] hover:bg-[#2A1618] rounded-lg transition-colors cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="bg-[#1A1A1E] border border-[#2C2C33] rounded-xl overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#2C2C33] text-xs font-medium text-[#8E8E98]">
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">UID</th>
                <th className="py-3 px-4">Source</th>
                <th className="py-3 px-4">Last Checked</th>
                <th className="py-3 px-4 text-right">New</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#222228] text-sm">
              {sortedActors.map((actor) => {
                const isChecking = checkingIds.has(actor.id);
                const isEditing = editingId === actor.id;
                const needsEnglishLabel = hasChineseText(actor.name);
                return (
                  <tr key={actor.id} className="hover:bg-[#232328]/60 transition-colors">
                    <td className="py-3 px-4 font-medium text-[#F4F4F5] min-w-[220px]">
                      {isEditing ? (
                        renderInlineEditor(actor)
                      ) : (
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span>{actor.name}</span>
                          {actor.chineseName && actor.chineseName !== actor.name && (
                            <span className="text-xs font-normal text-[#8E8E98]">{actor.chineseName}</span>
                          )}
                          {needsEnglishLabel && (
                            <button
                              type="button"
                              onClick={() => void handleTranslate(actor)}
                              disabled={translatingId === actor.id}
                              className="text-[11px] font-medium text-[#C084FC] hover:text-[#D8B4FE] inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
                            >
                              <Languages className="w-3 h-3" />
                              {translatingId === actor.id ? 'Translating...' : 'Translate'}
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-tabular text-[#A1A1AA]">
                      {actor.weiboUid}
                    </td>
                    <td className="py-3 px-4 text-xs text-[#A1A1AA]">
                      {actor.sourceMode === 'direct'
                        ? 'Direct feed'
                        : actor.sourceMode === 'web_index'
                        ? 'Web index'
                        : 'Pending'}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-tabular text-[#A1A1AA]">
                      {formatRelativeTime(actor.lastCheckedAt)}
                    </td>
                    <td className="py-3 px-4 text-xs font-mono-tabular text-right">
                      {actor.newPhotoCount > 0 ? (
                        <span className="text-[#C084FC] font-medium">{actor.newPhotoCount}</span>
                      ) : (
                        <span className="text-[#71717A]">0</span>
                      )}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          type="button"
                          onClick={() => (isEditing ? cancelEditing() : startEditing(actor))}
                          className="p-1.5 text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-md cursor-pointer"
                          title="Edit English label"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onCheckActor(actor)}
                          disabled={isChecking}
                          className="p-1.5 text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-md cursor-pointer disabled:opacity-50"
                          title="Check now"
                        >
                          <RefreshCw className={`w-4 h-4 ${isChecking ? 'animate-spin' : ''}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleAlert(actor)}
                          className="p-1.5 text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-md cursor-pointer"
                          title={actor.alertsEnabled ? 'Mute alerts' : 'Enable alerts'}
                        >
                          {actor.alertsEnabled ? <Bell className="w-4 h-4" /> : <BellOff className="w-4 h-4" />}
                        </button>
                        {isSafeHttpUrl(actor.profileUrl) && (
                          <a
                            href={actor.profileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="p-1.5 text-[#A1A1AA] hover:text-[#F4F4F5] hover:bg-[#232328] rounded-md"
                            title="Open Weibo page"
                          >
                            <ExternalLink className="w-4 h-4" />
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onRemoveActor(actor)}
                          className="p-1.5 text-[#8E8E98] hover:text-[#EF4444] hover:bg-[#2A1618] rounded-md cursor-pointer"
                          title="Remove actor"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
