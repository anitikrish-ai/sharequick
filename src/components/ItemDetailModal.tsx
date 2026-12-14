import React, { useMemo, useState } from 'react';
import { Archive, Check, Copy, ExternalLink, Share2, Trash2, X } from 'lucide-react';
import type { Folder, ItemType, SavedItem } from '../types.ts';
import { extractLinkDetails, getTextMetrics, sanitizeExternalUrl } from '../lib/detection.ts';
import { AppleSheet } from './AppleSheet.tsx';

interface ItemDetailModalProps {
  item: SavedItem;
  folders: Folder[];
  onClose: () => void;
  onUpdate: (updated: SavedItem) => Promise<void>;
  onDelete: (item: SavedItem) => Promise<void>;
  onShare: (item: SavedItem) => void;
}

export const ItemDetailModal: React.FC<ItemDetailModalProps> = ({
  item,
  folders,
  onClose,
  onUpdate,
  onDelete,
  onShare,
}) => {
  const [title, setTitle] = useState(item.title);
  const [content, setContent] = useState(item.content);
  const [url, setUrl] = useState(item.url ?? '');
  const [type, setType] = useState<ItemType>(item.type === 'link' ? 'link' : 'note');
  const [folderId, setFolderId] = useState<string>(item.folderId ?? '');
  const [tagsText, setTagsText] = useState(item.tags.join(', '));
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  const safeHref = sanitizeExternalUrl(url);
  const linkDetails = useMemo(() => extractLinkDetails(safeHref), [safeHref]);
  const textMetrics = useMemo(() => getTextMetrics(content), [content]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const tags = tagsText
        .split(/[,#\s]+/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);
      const uniqueTags = Array.from(new Set(tags));
      const cleanUrl = sanitizeExternalUrl(url);

      let domain: string | null = null;
      if (cleanUrl) {
        try {
          domain = new URL(cleanUrl).hostname.replace(/^www\./, '');
        } catch {
          domain = null;
        }
      }

      await onUpdate({
        ...item,
        title: title.trim() || 'Untitled',
        content,
        url: cleanUrl,
        domain,
        type,
        language: null,
        folderId: folderId || null,
        tags: uniqueTags,
        updatedAt: new Date().toISOString(),
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <AppleSheet labelledBy="item-detail-heading" maxWidthClass="max-w-xl" onClose={onClose}>
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.09] shrink-0">
        <h2 id="item-detail-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7]">
          Edit Saved Item
        </h2>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleCopy}
            aria-label="Copy content"
            className="px-2.5 py-1.5 rounded-[10px] text-xs font-medium text-[#3A3A3C] dark:text-[#D1D1D6] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] inline-flex items-center gap-1 cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#34C759]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button
            type="button"
            onClick={() => onShare(item)}
            className="px-2.5 py-1.5 rounded-[10px] text-xs font-medium text-[#3A3A3C] dark:text-[#D1D1D6] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] inline-flex items-center gap-1 cursor-pointer"
          >
            <Share2 className="w-3.5 h-3.5" />
            Share
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close editor"
            className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.1] flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <form onSubmit={handleSave} className="p-4 sm:p-5 flex flex-col gap-3 overflow-y-auto">
        {/* Smart Details Strip */}
        <div className="rounded-[12px] bg-black/[0.035] dark:bg-white/[0.05] px-3 py-2 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11.5px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
          <span className="font-semibold text-[#007AFF] dark:text-[#0A84FF]">
            {type === 'link' ? 'Link' : 'Text'}
          </span>
          {linkDetails && (
            <>
              <span aria-hidden="true">·</span>
              <span>{linkDetails.host}{linkDetails.pathSummary ?? ''}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span>
            {textMetrics.words} {textMetrics.words === 1 ? 'word' : 'words'} · {textMetrics.chars}{' '}
            {textMetrics.chars === 1 ? 'char' : 'chars'}
          </span>
          <span aria-hidden="true">·</span>
          <span>Source: {item.source}</span>
          <span aria-hidden="true">·</span>
          <span>Saved {new Date(item.createdAt).toLocaleDateString()}</span>
        </div>

        <div>
          <label htmlFor="edit-item-title" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            Title
          </label>
          <input
            id="edit-item-title"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label htmlFor="edit-item-type" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
              Content Type
            </label>
            <select
              id="edit-item-type"
              value={type}
              onChange={(e) => setType(e.target.value as ItemType)}
              className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              <option value="link" className="bg-white dark:bg-[#1C1C1E]">Link</option>
              <option value="note" className="bg-white dark:bg-[#1C1C1E]">Text</option>
            </select>
          </div>

          <div>
            <label htmlFor="edit-item-folder" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
              Folder
            </label>
            <select
              id="edit-item-folder"
              value={folderId}
              onChange={(e) => setFolderId(e.target.value)}
              className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7]"
            >
              <option value="" className="bg-white dark:bg-[#1C1C1E]">Unfiled</option>
              {folders
                .filter((f) => !f.deletedAt)
                .map((f) => (
                  <option key={f.id} value={f.id} className="bg-white dark:bg-[#1C1C1E]">
                    {f.name}
                  </option>
                ))}
            </select>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="edit-item-url" className="text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
              URL (optional)
            </label>
            {safeHref && (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs text-[#007AFF] dark:text-[#0A84FF] hover:underline"
              >
                Open Link <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
          <input
            id="edit-item-url"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            placeholder="https://..."
            className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm font-mono text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
          />
        </div>

        <div>
          <label htmlFor="edit-item-content" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            Content
          </label>
          <textarea
            id="edit-item-content"
            rows={5}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
          />
        </div>

        <div>
          <label htmlFor="edit-item-tags" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
            Tags (comma-separated)
          </label>
          <input
            id="edit-item-tags"
            type="text"
            value={tagsText}
            onChange={(e) => setTagsText(e.target.value)}
            placeholder="reading, reference, ideas"
            className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-sm text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/40"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-black/[0.06] dark:border-white/[0.09]">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={async () => {
                await onUpdate({
                  ...item,
                  isArchived: !item.isArchived,
                  updatedAt: new Date().toISOString(),
                });
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] hover:bg-black/[0.04] dark:hover:bg-white/[0.07] cursor-pointer"
            >
              <Archive className="w-3.5 h-3.5" />
              {item.isArchived ? 'Unarchive' : 'Archive'}
            </button>

            <button
              type="button"
              onClick={async () => {
                await onDelete(item);
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] border border-[#FF3B30]/25 text-xs font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/10 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-[11px] text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] dark:hover:bg-[#1E8EFF] text-xs font-semibold text-white cursor-pointer"
            >
              {saving ? 'Saving...' : 'Save Changes'}
            </button>
          </div>
        </div>
      </form>
    </AppleSheet>
  );
};
