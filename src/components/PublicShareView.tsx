import React, { useEffect, useState } from 'react';
import { ArrowLeft, Check, Copy, ExternalLink, Lock, ShieldAlert } from 'lucide-react';
import type { Folder, SavedItem, ShareLink } from '../types.ts';
import { sanitizeExternalUrl } from '../lib/detection.ts';
import { fetchPublicShareCloud } from '../lib/syncEngine.ts';
import { BrandLogo } from './BrandLogo.tsx';

interface PublicShareViewProps {
  slug: string;
  onBackHome: () => void;
}

interface SharePayload {
  requiresPassword: boolean;
  share?: ShareLink;
  folder?: Folder | null;
  items?: SavedItem[];
}

export const PublicShareView: React.FC<PublicShareViewProps> = ({ slug, onBackHome }) => {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<SharePayload | null>(null);
  const [password, setPassword] = useState('');
  const [unlocking, setUnlocking] = useState(false);
  const [unlockError, setUnlockError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setData(null);
    setPassword('');
    setUnlockError(null);

    if (!slug.trim()) {
      setError('Invalid or missing shared link.');
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    fetchPublicShareCloud(slug)
      .then((json) => {
        if (active) setData(json);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load shared item');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug]);

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    setUnlockError(null);
    setUnlocking(true);
    try {
      const json = await fetchPublicShareCloud(slug, password);
      setData(json);
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : 'Failed to unlock');
    } finally {
      setUnlocking(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = text;
        el.setAttribute('readonly', '');
        el.className = 'fixed -left-[9999px] top-0 opacity-0';
        document.body.appendChild(el);
        el.select();
        document.execCommand('copy');
        document.body.removeChild(el);
      } catch {
        return;
      }
    }
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] dark:bg-black text-[#1D1D1F] dark:text-[#F5F5F7] p-4 sm:p-6">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-4">
          <button
            type="button"
            onClick={onBackHome}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#007AFF] dark:text-[#0A84FF] hover:underline cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Open QuickSave Library
          </button>
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
            <BrandLogo size="xs" />
            <span>Shared via QuickSave</span>
          </span>
        </div>

        {loading && (
          <div className="qs-glass-card rounded-[20px] border border-black/[0.06] dark:border-white/[0.09] p-6 text-center text-xs text-[#6E6E73] dark:text-[#98989D]">
            Loading shared content...
          </div>
        )}

        {error && (
          <div className="qs-glass-card rounded-[20px] border border-[#FF3B30]/25 p-6 text-center">
            <ShieldAlert className="w-7 h-7 text-[#FF3B30] dark:text-[#FF453A] mx-auto mb-2.5" />
            <h1 className="text-base font-semibold">Link Unavailable</h1>
            <p className="mt-1 text-xs text-[#6E6E73] dark:text-[#98989D]">{error}</p>
          </div>
        )}

        {!loading && !error && data?.requiresPassword && (
          <div className="qs-glass-chrome rounded-[20px] border border-black/[0.07] dark:border-white/[0.1] p-5 max-w-sm mx-auto shadow-lg">
            <div className="flex items-center gap-2 mb-2">
              <Lock className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF]" />
              <h1 className="text-sm font-semibold">Protected Share: {data.share?.title}</h1>
            </div>
            <p className="text-xs text-[#6E6E73] dark:text-[#98989D] mb-3">
              Enter the password provided by the owner to view this shared content.
            </p>
            <form onSubmit={handleUnlock} className="flex flex-col gap-2.5">
              <label htmlFor="unlock-share-password" className="sr-only">
                Share password
              </label>
              <input
                id="unlock-share-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter password"
                required
                className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-xs"
              />
              {unlockError && <p className="text-xs text-[#FF3B30] dark:text-[#FF453A]">{unlockError}</p>}
              <button
                type="submit"
                disabled={unlocking}
                className="w-full py-2 rounded-[12px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] disabled:opacity-60 text-xs font-semibold text-white cursor-pointer"
              >
                {unlocking ? 'Unlocking...' : 'Unlock Content'}
              </button>
            </form>
          </div>
        )}

        {!loading && !error && data && !data.requiresPassword && (
          <div className="flex flex-col gap-3">
            <div className="qs-glass-card rounded-[20px] border border-black/[0.06] dark:border-white/[0.09] p-4">
              <h1 className="text-lg font-semibold tracking-[-0.015em]">
                {data.folder ? data.folder.name : data.share?.title}
              </h1>
              <p className="mt-0.5 text-xs text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                {data.items?.length ?? 0} {(data.items?.length ?? 0) === 1 ? 'item' : 'items'}
                {data.share ? ` · ${data.share.viewCount} views` : ''}
              </p>
            </div>

            {(data.items ?? []).length === 0 ? (
              <div className="qs-glass-card rounded-[20px] border border-black/[0.06] dark:border-white/[0.09] p-5 text-xs text-[#6E6E73] dark:text-[#98989D]">
                No items available in this shared link.
              </div>
            ) : (
              (data.items ?? []).map((item) => {
                const safeHref = sanitizeExternalUrl(item.url);
                return (
                  <article
                    key={item.id}
                    className="qs-glass-card qs-card-perf rounded-[18px] border border-black/[0.06] dark:border-white/[0.09] p-4 flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-semibold">{item.title}</h2>
                        <p className="text-[11px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                          {item.type === 'link' ? 'Link' : 'Text'}
                          {item.domain ? ` · ${item.domain}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleCopy(item.id, item.content)}
                        className="px-2.5 py-1 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === item.id ? (
                          <Check className="w-3.5 h-3.5 text-[#34C759]" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedId === item.id ? 'Copied' : 'Copy'}
                      </button>
                    </div>

                    <p className="text-xs sm:text-sm text-[#3A3A3C] dark:text-[#D1D1D6] whitespace-pre-wrap break-words">
                      {item.content}
                    </p>

                    {safeHref && (
                      <a
                        href={safeHref}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-[#007AFF] dark:text-[#0A84FF] hover:underline break-all"
                      >
                        <span>{safeHref}</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </article>
                );
              })
            )}
          </div>
        )}
      </div>
    </div>
  );
};
