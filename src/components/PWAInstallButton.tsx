import React, { useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall.ts';
import { AppleSheet } from './AppleSheet.tsx';

export const PWAInstallButton: React.FC = () => {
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
        className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] bg-white/80 dark:bg-[#1C1C1E]/80 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-white dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Download className="w-3.5 h-3.5" aria-hidden="true" />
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
          className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] bg-white/80 dark:bg-[#1C1C1E]/80 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-white dark:hover:bg-[#2C2C2E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
          Install on iOS
        </button>

        <AnimatePresence>
          {showIOSGuide && (
            <AppleSheet
              labelledBy="ios-install-heading"
              maxWidthClass="max-w-sm"
              onClose={() => setShowIOSGuide(false)}
            >
              <div className="p-4 sm:p-5">
                <div className="flex items-center justify-between mb-2">
                  <h3 id="ios-install-heading" className="text-[15px] font-semibold">
                    Install QuickSave on iOS
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowIOSGuide(false)}
                    aria-label="Close iOS install instructions"
                    className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.1] flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
                <p className="text-xs text-[#3A3A3C] dark:text-[#D1D1D6] leading-relaxed">
                  1. Tap the <strong>Share</strong> icon in Safari&apos;s toolbar.
                  <br />
                  2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  <br />
                  3. QuickSave will also appear in your iOS Share Menu.
                </p>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="mt-4 w-full py-2 rounded-[12px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white cursor-pointer"
                >
                  Done
                </button>
              </div>
            </AppleSheet>
          )}
        </AnimatePresence>
      </>
    );
  }

  return null;
};
