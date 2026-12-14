import React, { useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, Check, ClipboardPaste, Folder as FolderIcon, Plus } from 'lucide-react';
import type { Folder, SavedItem } from '../types.ts';
import { detectContent, findDuplicateItem, getTextMetrics } from '../lib/detection.ts';

interface QuickCaptureBarProps {
  items: SavedItem[];
  folders: Folder[];
  activeFolderId: string | null;
  autoSavePaste: boolean;
  onToggleAutoSavePaste: () => void;
  onSave: (payload: {
    rawContent: string;
    customTitle?: string;
    folderId: string | null;
    allowDuplicate?: boolean;
    source: 'web' | 'paste';
  }) => Promise<void>;
  onOpenItem: (item: SavedItem) => void;
}

export const QuickCaptureBar: React.FC<QuickCaptureBarProps> = ({
  items,
  folders,
  activeFolderId,
  autoSavePaste,
  onToggleAutoSavePaste,
  onSave,
  onOpenItem,
}) => {
  const [text, setText] = useState('');
  const [selectedFolderId, setSelectedFolderId] = useState<string>(activeFolderId ?? '');
  const [saving, setSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [duplicateMatch, setDuplicateMatch] = useState<SavedItem | null>(null);
  const [clipboardError, setClipboardError] = useState<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const preview = useMemo(() => {
    if (!text.trim()) return null;
    const detected = detectContent(text);
    const metrics = getTextMetrics(detected.content);
    return { ...detected, metrics };
  }, [text]);

  const effectiveFolderId = selectedFolderId || activeFolderId || null;

  const submitSave = async (raw: string, source: 'web' | 'paste', allowDuplicate = false) => {
    const trimmed = raw.trim();
    if (!trimmed || saving) return;

    const detected = detectContent(trimmed);
    if (!allowDuplicate) {
      const dup = findDuplicateItem(items, detected.contentHash, detected.url);
      if (dup) {
        setDuplicateMatch(dup);
        return;
      }
    }

    setSaving(true);
    setDuplicateMatch(null);
    setClipboardError(null);
    try {
      await onSave({
        rawContent: trimmed,
        folderId: effectiveFolderId,
        allowDuplicate,
        source,
      });
      setText('');
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 1600);
    } finally {
      setSaving(false);
    }
  };

  const handlePasteEvent = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    if (!autoSavePaste) return;
    const pasted = e.clipboardData.getData('text');
    if (pasted && pasted.trim() && !text.trim()) {
      e.preventDefault();
      setText(pasted);
      void submitSave(pasted, 'paste', false);
    }
  };

  const handleOneClickClipboardSave = async () => {
    setClipboardError(null);
    try {
      const clip = await navigator.clipboard.readText();
      if (!clip || !clip.trim()) {
        setClipboardError('Clipboard is empty. Copy a link or text first.');
        inputRef.current?.focus();
        return;
      }
      setText(clip);
      await submitSave(clip, 'paste', false);
    } catch {
      setClipboardError('Clipboard permission needed. Paste directly into the box.');
      inputRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void submitSave(text, 'web', false);
    }
  };

  return (
    <section
      aria-label="Quick capture"
      className="qs-glass-chrome rounded-[20px] border border-black/[0.06] dark:border-white/[0.1] p-3 sm:p-3.5 transition-colors duration-150"
    >
      <div className="flex flex-col gap-2.5">
        <div>
          <label htmlFor="quick-capture-input" className="sr-only">
            Paste a link or type any text to save
          </label>
          <textarea
            id="quick-capture-input"
            ref={inputRef}
            rows={text.includes('\n') || text.length > 90 ? 3 : 1}
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              if (duplicateMatch) setDuplicateMatch(null);
            }}
            onPaste={handlePasteEvent}
            onKeyDown={handleKeyDown}
            placeholder="Paste a link or type text to save..."
            className="w-full min-h-[42px] resize-none rounded-[14px] border border-black/[0.05] dark:border-white/[0.08] bg-black/[0.03] dark:bg-white/[0.05] px-3.5 py-2.5 text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] dark:placeholder:text-[#8E8E93] focus:bg-white dark:focus:bg-[#2C2C2E]/80 focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35 dark:focus:ring-[#0A84FF]/40 focus:border-[#007AFF]/50 transition-[background-color,border-color,box-shadow] duration-150 leading-snug"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
            <div className="flex items-center gap-1.5">
              <FolderIcon className="w-3.5 h-3.5 text-[#86868B]" aria-hidden="true" />
              <label htmlFor="capture-folder-select" className="sr-only">
                Destination folder
              </label>
              <select
                id="capture-folder-select"
                value={selectedFolderId}
                onChange={(e) => setSelectedFolderId(e.target.value)}
                className="bg-transparent text-xs font-medium text-[#1D1D1F] dark:text-[#E5E5EA] focus:outline-none cursor-pointer"
              >
                <option value="" className="bg-white dark:bg-[#1C1C1E]">
                  {activeFolderId
                    ? folders.find((f) => f.id === activeFolderId)?.name ?? 'Folder'
                    : 'No folder'}
                </option>
                {folders
                  .filter((f) => !f.deletedAt)
                  .map((f) => (
                    <option key={f.id} value={f.id} className="bg-white dark:bg-[#1C1C1E]">
                      {f.name}
                    </option>
                  ))}
              </select>
            </div>

            <span aria-hidden="true" className="text-black/15 dark:text-white/15">
              ·
            </span>

            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none min-h-[32px]">
              <input
                type="checkbox"
                checked={autoSavePaste}
                onChange={onToggleAutoSavePaste}
                className="rounded border-black/20 dark:border-white/20 accent-[#007AFF] dark:accent-[#0A84FF] focus:ring-[#007AFF]"
              />
              <span>Auto-save paste</span>
            </label>

            <AnimatePresence>
              {preview && (
                <motion.span
                  initial={{ opacity: 0, y: 2 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 2 }}
                  transition={{ duration: 0.16 }}
                  className="inline-flex items-center gap-2 text-[#007AFF] dark:text-[#0A84FF] font-medium tabular-nums"
                >
                  <span aria-hidden="true" className="text-black/15 dark:text-white/15">
                    ·
                  </span>
                  <span>
                    {preview.type === 'link'
                      ? `Link${preview.domain ? ` · ${preview.domain}` : ''}`
                      : `Text · ${preview.metrics.words} ${preview.metrics.words === 1 ? 'word' : 'words'}`}
                  </span>
                </motion.span>
              )}
            </AnimatePresence>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={handleOneClickClipboardSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 min-h-[36px] sm:min-h-[34px] px-3 py-1.5 rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] bg-black/[0.03] dark:bg-white/[0.07] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.06] dark:hover:bg-white/[0.12] active:scale-[0.98] transition-[background-color,transform] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
              Paste & Save
            </button>

            <button
              type="button"
              onClick={() => void submitSave(text, 'web', false)}
              disabled={!text.trim() || saving}
              className="inline-flex items-center gap-1 min-h-[36px] sm:min-h-[34px] px-3.5 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] dark:hover:bg-[#1E8EFF] disabled:opacity-40 disabled:pointer-events-none text-xs font-semibold text-white shadow-sm active:scale-[0.98] transition-[background-color,transform,opacity] duration-150 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {justSaved ? (
                <>
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  Saved
                </>
              ) : (
                <>
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                  {saving ? 'Saving...' : 'Save'}
                </>
              )}
            </button>
          </div>
        </div>

        {clipboardError && (
          <p role="status" className="text-xs text-amber-700 dark:text-amber-400">
            {clipboardError}
          </p>
        )}

        <AnimatePresence>
          {duplicateMatch && (
            <motion.div
              role="alert"
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.18 }}
              className="flex flex-wrap items-center justify-between gap-2 rounded-[14px] border border-amber-400/40 dark:border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs"
            >
              <div className="flex items-center gap-2 text-amber-900 dark:text-amber-200">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true" />
                <span>
                  Duplicate: <strong className="font-semibold">{duplicateMatch.title}</strong> is already saved.
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onOpenItem(duplicateMatch)}
                  className="px-2.5 py-1 rounded-[9px] border border-black/10 dark:border-white/15 bg-white dark:bg-[#2C2C2E] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] transition-colors cursor-pointer"
                >
                  Open
                </button>
                <button
                  type="button"
                  onClick={() => void submitSave(text, 'web', true)}
                  className="px-2.5 py-1 rounded-[9px] bg-amber-600 hover:bg-amber-700 font-medium text-white transition-colors cursor-pointer"
                >
                  Save Anyway
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </section>
  );
};
