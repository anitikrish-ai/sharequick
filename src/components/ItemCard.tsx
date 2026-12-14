import React, { useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Pin,
  Share2,
  Trash2,
} from 'lucide-react';
import type { Folder, SavedItem, ViewMode } from '../types.ts';
import { extractLinkDetails, getTextMetrics, sanitizeExternalUrl } from '../lib/detection.ts';

interface ItemCardProps {
  item: SavedItem;
  folder: Folder | undefined;
  viewMode: ViewMode;
  onOpen: (item: SavedItem) => void;
  onTogglePin: (item: SavedItem) => void;
  onDelete: (item: SavedItem) => void;
  onShare: (item: SavedItem) => void;
  onTagClick: (tag: string) => void;
}

function formatRelativeTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  if (diff < 60_000) return 'Just now';
  const mins = Math.floor(diff / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function formatSourceLabel(source: SavedItem['source']): string | null {
  if (source === 'extension') return 'Extension';
  if (source === 'email') return 'Email';
  if (source === 'share') return 'Share';
  if (source === 'import') return 'Import';
  return null;
}

const ItemCardComponent: React.FC<ItemCardProps> = ({
  item,
  folder,
  viewMode,
  onOpen,
  onTogglePin,
  onDelete,
  onShare,
  onTagClick,
}) => {
  const [copied, setCopied] = useState(false);
  const safeHref = sanitizeExternalUrl(item.url);
  const isLink = item.type === 'link';

  const linkDetails = useMemo(() => (safeHref ? extractLinkDetails(safeHref) : null), [safeHref]);
  const textMetrics = useMemo(() => (!isLink ? getTextMetrics(item.content) : null), [isLink, item.content]);
  const sourceBadge = formatSourceLabel(item.source);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(item.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard blocked
    }
  };

  const TypeIcon = isLink ? Link2 : FileText;

  const actionButtons = (
    <div className="flex items-center gap-0.5 shrink-0">
      {safeHref && (
        <a
          href={safeHref}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Open '${item.title}' in new tab`}
          title="Open link"
          className="min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-[9px] text-[#86868B] hover:text-[#007AFF] dark:hover:text-[#0A84FF] hover:bg-[#007AFF]/10 active:scale-[0.94] transition-[color,background-color,transform] duration-150"
        >
          <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
        </a>
      )}

      <button
        type="button"
        onClick={handleCopy}
        aria-label={`Copy '${item.title}'`}
        title="Copy"
        className="min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-[9px] text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.94] transition-[color,background-color,transform] duration-150 cursor-pointer"
      >
        {copied ? (
          <Check className="w-3.5 h-3.5 text-[#34C759] dark:text-[#30D158]" aria-hidden="true" />
        ) : (
          <Copy className="w-3.5 h-3.5" aria-hidden="true" />
        )}
      </button>

      <button
        type="button"
        onClick={() => onTogglePin(item)}
        aria-label={item.isPinned ? `Unpin '${item.title}'` : `Pin '${item.title}'`}
        title={item.isPinned ? 'Unpin' : 'Pin'}
        className={`min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-[9px] active:scale-[0.94] transition-[color,background-color,transform] duration-150 cursor-pointer ${
          item.isPinned
            ? 'text-[#007AFF] dark:text-[#0A84FF] bg-[#007AFF]/12 dark:bg-[#0A84FF]/16'
            : 'text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
        }`}
      >
        <Pin className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => onShare(item)}
        aria-label={`Share '${item.title}'`}
        title="Share"
        className="min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-[9px] text-[#86868B] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-[0.94] transition-[color,background-color,transform] duration-150 cursor-pointer"
      >
        <Share2 className="w-3.5 h-3.5" aria-hidden="true" />
      </button>

      <button
        type="button"
        onClick={() => onDelete(item)}
        aria-label={`Delete '${item.title}'`}
        title="Delete"
        className="min-h-[34px] min-w-[34px] sm:min-h-[30px] sm:min-w-[30px] flex items-center justify-center rounded-[9px] text-[#86868B] hover:text-[#FF3B30] dark:hover:text-[#FF453A] hover:bg-[#FF3B30]/10 active:scale-[0.94] transition-[color,background-color,transform] duration-150 cursor-pointer"
      >
        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
      </button>
    </div>
  );

  return (
    <article
      className={`group qs-glass-card qs-card-perf rounded-[18px] border border-black/[0.06] dark:border-white/[0.09] hover:border-[#007AFF]/35 dark:hover:border-[#0A84FF]/40 hover:shadow-[0_6px_20px_-8px_rgba(0,0,0,0.12)] transition-[border-color,box-shadow] duration-150 ${
        viewMode === 'grid' ? 'p-3.5 flex flex-col gap-2' : 'p-3 sm:px-3.5 sm:py-3 flex flex-col gap-1.5'
      }`}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="min-w-0 flex-1 flex items-start gap-2.5">
          <span
            className={`w-8 h-8 rounded-[10px] flex items-center justify-center shrink-0 mt-0.5 ${
              isLink
                ? 'bg-[#007AFF]/10 text-[#007AFF] dark:bg-[#0A84FF]/15 dark:text-[#0A84FF]'
                : 'bg-black/[0.045] text-[#1D1D1F] dark:bg-white/[0.08] dark:text-[#F5F5F7]'
            }`}
            aria-hidden="true"
          >
            <TypeIcon className="w-4 h-4" />
          </span>

          <div className="min-w-0 flex-1">
            <button
              type="button"
              onClick={() => onOpen(item)}
              className={`text-left text-[14px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#007AFF] dark:hover:text-[#0A84FF] cursor-pointer focus-visible:outline-none focus-visible:underline leading-snug ${
                viewMode === 'grid' ? 'line-clamp-2' : 'line-clamp-2 sm:truncate'
              }`}
            >
              {item.title}
            </button>

            {/* Unboxed Apple Secondary Metadata */}
            <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
              <span className="font-medium text-[#3A3A3C] dark:text-[#D1D1D6]">
                {isLink ? 'Link' : 'Text'}
              </span>

              {isLink && linkDetails && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="truncate max-w-[160px] text-[#3A3A3C] dark:text-[#D1D1D6]">
                    {linkDetails.host}
                  </span>
                  {linkDetails.pathSummary && (
                    <span className="hidden sm:inline truncate max-w-[170px] font-mono text-[10.5px] text-[#86868B] dark:text-[#8E8E93]">
                      {linkDetails.pathSummary}
                    </span>
                  )}
                </>
              )}

              {!isLink && textMetrics && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {textMetrics.words} {textMetrics.words === 1 ? 'word' : 'words'} · {textMetrics.chars}{' '}
                    {textMetrics.chars === 1 ? 'char' : 'chars'}
                  </span>
                </>
              )}

              {folder && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-medium text-[#007AFF] dark:text-[#0A84FF]">{folder.name}</span>
                </>
              )}

              <span aria-hidden="true">·</span>
              <span title={new Date(item.createdAt).toLocaleString()}>
                {formatRelativeTime(item.updatedAt)}
              </span>

              {sourceBadge && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>via {sourceBadge}</span>
                </>
              )}

              {item.syncStatus === 'pending' && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-amber-600 dark:text-amber-400 font-medium">Pending sync</span>
                </>
              )}
            </div>
          </div>
        </div>

        {viewMode === 'list' && <div className="hidden sm:block">{actionButtons}</div>}
      </div>

      {/* Content & Smart Preview */}
      <div className="pl-[42px] text-[12.5px] sm:text-[13px] text-[#3A3A3C] dark:text-[#C7C7CC] leading-relaxed break-words">
        {safeHref && item.content === item.url ? (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-[12px] font-mono text-[#007AFF] dark:text-[#0A84FF] hover:underline break-all"
          >
            <span className="line-clamp-1">{safeHref}</span>
          </a>
        ) : (
          <p className={viewMode === 'grid' ? 'line-clamp-3 whitespace-pre-wrap' : 'line-clamp-2 whitespace-pre-wrap'}>
            {item.content}
          </p>
        )}

        {safeHref && item.content !== item.url && (
          <a
            href={safeHref}
            target="_blank"
            rel="noopener noreferrer"
            className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-mono text-[#007AFF] dark:text-[#0A84FF] hover:underline break-all"
          >
            <span className="line-clamp-1">{safeHref}</span>
            <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
          </a>
        )}
      </div>

      {/* Footer Tags + Actions (Mobile & Grid) */}
      <div
        className={`pl-[42px] flex items-center justify-between gap-2 ${
          viewMode === 'grid'
            ? 'mt-auto pt-2 border-t border-black/[0.06] dark:border-white/[0.08]'
            : 'sm:hidden pt-1.5 border-t border-black/[0.06] dark:border-white/[0.08]'
        }`}
      >
        <div className="min-w-0 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
          {item.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onTagClick(tag)}
              className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] transition-colors cursor-pointer"
            >
              #{tag}
            </button>
          ))}
        </div>
        {actionButtons}
      </div>

      {viewMode === 'list' && item.tags.length > 0 && (
        <div className="hidden sm:flex pl-[42px] flex-wrap items-center gap-x-2 gap-y-0.5 text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
          {item.tags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => onTagClick(tag)}
              className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] transition-colors cursor-pointer"
            >
              #{tag}
            </button>
          ))}
        </div>
      )}
    </article>
  );
};

export const ItemCard = React.memo(ItemCardComponent);
