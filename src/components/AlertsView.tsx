import { useState } from 'react';
import { Bell, Check, CheckCheck, ExternalLink, FolderDown, Link2, Trash2 } from 'lucide-react';
import type { PhotoAlert, UserSettings } from '../types';
import {
  buildPhotoFilename,
  copyTextToClipboard,
  downloadPhotosAsZip,
  formatRelativeTime,
  getProxyImageUrl,
  isSafeHttpUrl,
} from '../lib/weiboUtils';

const ARCHIVE_STILL_URL = '/src/assets/images/archive_contact_sheet_1798305249786.jpg';

interface AlertsViewProps {
  alerts: PhotoAlert[];
  settings: UserSettings;
  notificationPermission: NotificationPermission | 'unsupported';
  onRequestBrowserAlerts: () => void;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onMarkRead: (alertId: string, read: boolean) => void;
  onMarkAllRead: () => void;
  onDeleteAlert: (alertId: string) => void;
  onToast: (msg: string) => void;
}

export function AlertsView({
  alerts,
  settings,
  notificationPermission,
  onRequestBrowserAlerts,
  onUpdateSettings,
  onMarkRead,
  onMarkAllRead,
  onDeleteAlert,
  onToast,
}: AlertsViewProps) {
  const [filter, setFilter] = useState<'all' | 'unread'>('all');
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const unreadCount = alerts.filter((a) => !a.read).length;
  const visible = filter === 'unread' ? alerts.filter((a) => !a.read) : alerts;

  const handleDownloadAlertPhotos = async (alert: PhotoAlert) => {
    if (alert.photoUrls.length === 0) return;
    setDownloadingId(alert.id);
    try {
      const items = alert.photoUrls.map((url, idx) => ({
        url,
        filename: buildPhotoFilename(alert.actorName, alert.postId, idx),
      }));
      const zipName = `${alert.actorName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${alert.postId}.zip`;
      const result = await downloadPhotosAsZip(items, zipName);
      onToast(`Downloaded ${result.succeeded} photos from ${alert.actorName}.`);
    } catch {
      onToast('Could not download photos from this alert.');
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-8">
      {/* Editorial Alert Settings Header */}
      <section className="grid lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-white border border-[#E5E5E0] rounded-xl p-6 md:p-8 flex flex-col justify-between gap-6">
          <div className="space-y-2">
            <h1 className="font-display text-3xl font-semibold tracking-tight text-balance">
              New photo alerts
            </h1>
            <p className="text-sm text-[#57534E] leading-relaxed max-w-xl">
              Get notified whenever a tracked actor publishes new photos or studio updates. Alerts stay right here and can trigger browser notifications while this tab is open.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 gap-6 pt-5 border-t border-[#E5E5E0]">
            {/* Auto-check interval */}
            <div className="space-y-2">
              <label className="block text-xs font-medium text-[#57534E]">
                Auto-check schedule
              </label>
              <div className="flex flex-wrap gap-1 p-1 bg-[#F3F3EF] rounded-lg">
                {([0, 15, 30, 60] as const).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => onUpdateSettings({ autoCheckMinutes: mins })}
                    className={`flex-1 min-w-[54px] px-2.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                      settings.autoCheckMinutes === mins
                        ? 'bg-white text-[#18181B] shadow-xs'
                        : 'text-[#57534E] hover:text-[#18181B]'
                    }`}
                  >
                    {mins === 0 ? 'Manual' : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>

            {/* Notification toggles */}
            <div className="space-y-2">
              <span className="block text-xs font-medium text-[#57534E]">
                Alert delivery
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={onRequestBrowserAlerts}
                  className={`flex-1 px-3 py-2 text-xs font-medium rounded-lg border transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer ${
                    settings.browserAlerts && notificationPermission === 'granted'
                      ? 'bg-[#18181B] text-white border-[#18181B]'
                      : 'bg-white text-[#18181B] border-[#E5E5E0] hover:bg-[#F3F3EF]'
                  }`}
                >
                  <Bell className="w-3.5 h-3.5" />
                  {notificationPermission === 'unsupported'
                    ? 'Unavailable'
                    : notificationPermission === 'granted' && settings.browserAlerts
                    ? 'Browser On'
                    : notificationPermission === 'denied'
                    ? 'Blocked in Browser'
                    : 'Enable Browser Alerts'}
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateSettings({ soundAlerts: !settings.soundAlerts })}
                  className={`px-3 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    settings.soundAlerts
                      ? 'bg-[#F3F3EF] text-[#18181B] border-[#D6D3CD]'
                      : 'bg-white text-[#78716C] border-[#E5E5E0]'
                  }`}
                >
                  {settings.soundAlerts ? 'Chime On' : 'Chime Off'}
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl overflow-hidden border border-[#E5E5E0] bg-[#EFECE6] min-h-[220px]">
          <img
            src={ARCHIVE_STILL_URL}
            alt="Monochrome portrait prints arranged beside a brass photographer loupe"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
        </div>
      </section>

      {/* Alert Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E5E5E0] pb-3">
        <div className="flex items-center gap-1 p-1 bg-[#F3F3EF] rounded-lg">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              filter === 'all' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E] hover:text-[#18181B]'
            }`}
          >
            All ({alerts.length})
          </button>
          <button
            type="button"
            onClick={() => setFilter('unread')}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              filter === 'unread' ? 'bg-white text-[#18181B] shadow-xs' : 'text-[#57534E] hover:text-[#18181B]'
            }`}
          >
            Unread ({unreadCount})
          </button>
        </div>

        {unreadCount > 0 && (
          <button
            type="button"
            onClick={onMarkAllRead}
            className="text-xs font-medium text-[#57534E] hover:text-[#18181B] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <CheckCheck className="w-3.5 h-3.5" />
            Mark all read
          </button>
        )}
      </div>

      {/* Alert Feed */}
      {visible.length === 0 ? (
        <div className="bg-white border border-[#E5E5E0] rounded-xl p-10 text-center space-y-2">
          <h2 className="font-display text-xl font-semibold">
            {filter === 'unread' ? 'All caught up' : 'No alerts yet'}
          </h2>
          <p className="text-sm text-[#57534E] max-w-md mx-auto">
            {filter === 'unread'
              ? 'Every photo update alert has been reviewed.'
              : 'Track actors and run a check to start receiving new photo alerts here.'}
          </p>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E5E0] rounded-xl divide-y divide-[#E5E5E0]">
          {visible.map((alert) => {
            const thumb = alert.previewPhotoUrl ? getProxyImageUrl(alert.previewPhotoUrl) : '';
            return (
              <div
                key={alert.id}
                className={`p-4 md:p-5 flex flex-col sm:flex-row gap-4 sm:items-center justify-between transition-colors ${
                  alert.read ? 'opacity-75' : 'bg-white'
                }`}
              >
                <div className="flex gap-4 min-w-0 items-start">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={alert.actorName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 rounded-lg object-cover shrink-0 bg-[#F3F3EF]"
                    />
                  ) : (
                    <div className="w-16 h-16 rounded-lg bg-[#F3F3EF] shrink-0 flex items-center justify-center font-display text-sm font-semibold text-[#57534E]">
                      {alert.actorName.slice(0, 2).toUpperCase()}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#78716C]">
                      <span className="font-semibold text-[#18181B] text-sm">{alert.actorName}</span>
                      {!alert.read && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-[#C81E1E]">New</span>
                        </>
                      )}
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">
                        {alert.photoCount > 0 ? `${alert.photoCount} photo${alert.photoCount === 1 ? '' : 's'}` : 'Update'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{formatRelativeTime(alert.detectedAt)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{alert.sourceMode === 'direct' ? 'Direct feed' : 'Web index'}</span>
                    </div>
                    <p className="text-sm text-[#57534E] line-clamp-2 leading-relaxed">
                      {alert.caption}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0 self-end sm:self-center">
                  {(alert.photoUrls.length > 0 || isSafeHttpUrl(alert.postUrl)) && (
                    <button
                      type="button"
                      onClick={async () => {
                        const urls =
                          alert.photoUrls.length > 0
                            ? alert.photoUrls.filter((u) => isSafeHttpUrl(u))
                            : [alert.postUrl];
                        const ok = await copyTextToClipboard(urls.join('\n'));
                        onToast(
                          ok
                            ? urls.length === 1
                              ? 'Copied link — ready to paste in Discord.'
                              : `Copied ${urls.length} direct photo links.`
                            : 'Could not copy links.'
                        );
                      }}
                      className="px-3 py-1.5 text-xs font-medium text-[#18181B] bg-[#F3F3EF] hover:bg-[#E7E5DE] rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      {alert.photoUrls.length > 1 ? `Copy (${alert.photoUrls.length})` : 'Copy Link'}
                    </button>
                  )}
                  {alert.photoUrls.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleDownloadAlertPhotos(alert)}
                      disabled={downloadingId === alert.id}
                      className="px-3 py-1.5 text-xs font-medium bg-[#18181B] hover:bg-[#27272A] text-white rounded-lg flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                    >
                      <FolderDown className="w-3.5 h-3.5" />
                      {downloadingId === alert.id ? 'Saving...' : 'Download'}
                    </button>
                  )}
                  {isSafeHttpUrl(alert.postUrl) && (
                    <a
                      href={alert.postUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-2 text-[#57534E] hover:text-[#18181B] hover:bg-[#F3F3EF] rounded-lg transition-colors"
                      title="Open source post"
                    >
                      <ExternalLink className="w-4 h-4" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onMarkRead(alert.id, !alert.read)}
                    className="p-2 text-[#57534E] hover:text-[#18181B] hover:bg-[#F3F3EF] rounded-lg transition-colors cursor-pointer"
                    title={alert.read ? 'Mark unread' : 'Mark read'}
                  >
                    <Check className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteAlert(alert.id)}
                    className="p-2 text-[#78716C] hover:text-[#C81E1E] hover:bg-[#FEF2F2] rounded-lg transition-colors cursor-pointer"
                    title="Dismiss alert"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
