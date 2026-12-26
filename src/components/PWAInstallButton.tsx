import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="font-medium text-[#F4F4F5] hover:text-[#EF4444] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="font-medium text-[#F4F4F5] hover:text-[#EF4444] flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
        >
          <Share className="w-3.5 h-3.5" />
          Add to Home Screen
        </button>

        {showIOSGuide && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-5"
            role="dialog"
            aria-modal="true"
            aria-label="Add to Home Screen instructions"
          >
            <div className="w-full max-w-sm rounded-xl bg-[#1A1A1E] border border-[#2C2C33] p-6 space-y-4 text-[#F4F4F5]">
              <div className="flex items-start justify-between gap-3">
                <h2 className="font-display text-xl font-semibold">Add to Home Screen</h2>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close instructions"
                  className="p-1.5 rounded-lg text-[#A1A1AA] hover:bg-[#232328] hover:text-[#F4F4F5] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <ol className="text-sm text-[#A1A1AA] space-y-2 leading-relaxed list-decimal list-inside">
                <li>Tap the <strong className="text-[#F4F4F5]">Share</strong> button in Safari&apos;s toolbar.</li>
                <li>Scroll down and tap <strong className="text-[#F4F4F5]">Add to Home Screen</strong>.</li>
                <li>Open <strong className="text-[#F4F4F5]">CDrama Lens</strong> from your home screen for full-screen mode with no browser bar.</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full py-2.5 text-sm font-medium bg-[#F4F4F5] hover:bg-white text-[#111113] rounded-lg transition-colors cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
