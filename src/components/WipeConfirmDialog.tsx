import React, { useState } from 'react';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { AppleSheet } from './AppleSheet.tsx';

interface WipeConfirmDialogProps {
  hasCloudAccount: boolean;
  onClose: () => void;
  onConfirmWipe: (confirmationText: string) => Promise<void>;
}

const REQUIRED_PHRASE = 'DELETE EVERYTHING';

export const WipeConfirmDialog: React.FC<WipeConfirmDialogProps> = ({
  hasCloudAccount,
  onClose,
  onConfirmWipe,
}) => {
  const [typedPhrase, setTypedPhrase] = useState('');
  const [wiping, setWiping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isMatched = typedPhrase.trim() === REQUIRED_PHRASE;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isMatched || wiping) return;
    setWiping(true);
    setError(null);
    try {
      await onConfirmWipe(typedPhrase.trim());
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to erase data');
      setWiping(false);
    }
  };

  return (
    <AppleSheet
      labelledBy="wipe-dialog-heading"
      maxWidthClass="max-w-md"
      zIndexClass="z-[60]"
      onClose={onClose}
    >
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.09] shrink-0">
        <div className="flex items-center gap-2 text-[#FF3B30] dark:text-[#FF453A]">
          <AlertTriangle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <h2 id="wipe-dialog-heading" className="text-[15px] font-semibold tracking-[-0.01em]">
            Erase All Data & Existence
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Cancel erase data"
          className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.1] flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <form onSubmit={handleSubmit} className="p-4 sm:p-5 flex flex-col gap-3 overflow-y-auto">
        <div className="text-[13.5px] text-[#3A3A3C] dark:text-[#D1D1D6] leading-relaxed space-y-2">
          <p>
            This permanently deletes <strong className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">everything</strong> associated with your QuickSave workspace:
          </p>
          <ul className="list-disc pl-5 text-xs space-y-1 text-[#6E6E73] dark:text-[#98989D]">
            <li>All saved links, text notes, tags, and folders</li>
            <li>All shared links (immediately invalidated) and email-to-save history</li>
            <li>All local IndexedDB storage, offline queue, and cached preferences</li>
            {hasCloudAccount && (
              <li>Your cloud account profile, email alias, and server database records</li>
            )}
          </ul>
          <p className="text-xs font-medium text-[#FF3B30] dark:text-[#FF453A]">
            This action is irreversible and cannot be undone.
          </p>
        </div>

        <div>
          <label
            htmlFor="wipe-confirmation-input"
            className="block text-xs font-medium text-[#3A3A3C] dark:text-[#D1D1D6] mb-1.5"
          >
            Write <code className="font-mono font-semibold text-[#FF3B30] dark:text-[#FF453A]">{REQUIRED_PHRASE}</code> to confirm:
          </label>
          <input
            id="wipe-confirmation-input"
            type="text"
            value={typedPhrase}
            onChange={(e) => setTypedPhrase(e.target.value)}
            placeholder={REQUIRED_PHRASE}
            autoComplete="off"
            className="w-full rounded-[12px] border border-black/[0.08] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.05] px-3.5 py-2.5 text-sm font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#FF3B30]/40 focus:border-[#FF3B30]"
          />
        </div>

        {error && <p className="text-xs text-[#FF3B30] dark:text-[#FF453A]">{error}</p>}

        <div className="flex items-center justify-end gap-2 pt-3 border-t border-black/[0.06] dark:border-white/[0.09]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-[11px] text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!isMatched || wiping}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[11px] bg-[#FF3B30] hover:bg-[#E02E24] dark:bg-[#FF453A] disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-white transition-colors cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            {wiping ? 'Erasing Everything...' : 'Erase All Data Permanently'}
          </button>
        </div>
      </form>
    </AppleSheet>
  );
};
