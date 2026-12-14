import React, { useState } from 'react';
import { Check, Copy, Lock, Share2, ShieldOff, X } from 'lucide-react';
import type { ShareLink, UserAccount } from '../types.ts';
import { createShareLinkCloud, revokeShareLinkCloud } from '../lib/syncEngine.ts';
import { AppleSheet } from './AppleSheet.tsx';

interface ShareModalProps {
  targetType: 'item' | 'folder';
  targetId: string;
  targetTitle: string;
  user: UserAccount | null;
  existingShares: ShareLink[];
  onClose: () => void;
  onShareCreated: (share: ShareLink) => void;
  onShareRevoked: (shareId: string) => void;
  onOpenAuth: () => void;
}

export const ShareModal: React.FC<ShareModalProps> = ({
  targetType,
  targetId,
  targetTitle,
  user,
  existingShares,
  onClose,
  onShareCreated,
  onShareRevoked,
  onOpenAuth,
}) => {
  const [password, setPassword] = useState('');
  const [expiryPreset, setExpiryPreset] = useState<'never' | '24h' | '7d' | '30d'>('never');
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  const relevantShares = existingShares.filter(
    (s) => s.targetType === targetType && s.targetId === targetId,
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setCreating(true);
    setError(null);

    let expiresAt: string | null = null;
    if (expiryPreset === '24h') expiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    if (expiryPreset === '7d') expiresAt = new Date(Date.now() + 7 * 24 * 3600 * 1000).toISOString();
    if (expiryPreset === '30d') expiresAt = new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString();

    try {
      const share = await createShareLinkCloud(user, {
        targetType,
        targetId,
        title: targetTitle,
        password: password.trim() || undefined,
        expiresAt,
      });
      onShareCreated(share);
      setPassword('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create share link');
    } finally {
      setCreating(false);
    }
  };

  const handleRevoke = async (shareId: string) => {
    if (!user) return;
    const ok = await revokeShareLinkCloud(user, shareId);
    if (ok) {
      onShareRevoked(shareId);
    }
  };

  const copyShareUrl = async (slug: string) => {
    const url = `${window.location.origin}/s/${slug}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
      } else {
        throw new Error('Clipboard API unavailable');
      }
    } catch {
      try {
        const el = document.createElement('textarea');
        el.value = url;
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
    setCopiedSlug(slug);
    setTimeout(() => setCopiedSlug(null), 1500);
  };

  return (
    <AppleSheet labelledBy="share-modal-heading" maxWidthClass="max-w-md" onClose={onClose}>
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.09] shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Share2 className="w-4 h-4 text-[#007AFF] dark:text-[#0A84FF] shrink-0" />
          <h2 id="share-modal-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
            Share {targetType === 'folder' ? 'Collection' : 'Item'}: {targetTitle}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close share dialog"
          className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.1] flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-4 sm:p-5 flex flex-col gap-3.5 overflow-y-auto">
        {!user ? (
          <div className="rounded-[14px] bg-black/[0.035] dark:bg-white/[0.05] p-3.5 text-xs">
            <p className="text-[#3A3A3C] dark:text-[#D1D1D6] leading-relaxed">
              Sign in to your cloud account to generate live public or password-protected share links synced across devices.
            </p>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenAuth();
              }}
              className="mt-2.5 px-3.5 py-2 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white cursor-pointer"
            >
              Sign In or Create Account
            </button>
          </div>
        ) : (
          <>
            <form onSubmit={handleCreate} className="flex flex-col gap-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label htmlFor="share-password" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                    Optional Password
                  </label>
                  <input
                    id="share-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Leave empty for public"
                    className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                  />
                </div>

                <div>
                  <label htmlFor="share-expiry" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                    Expiration
                  </label>
                  <select
                    id="share-expiry"
                    value={expiryPreset}
                    onChange={(e) => setExpiryPreset(e.target.value as 'never' | '24h' | '7d' | '30d')}
                    className="w-full rounded-[12px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-2 text-xs text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    <option value="never" className="bg-white dark:bg-[#1C1C1E]">Never expires</option>
                    <option value="24h" className="bg-white dark:bg-[#1C1C1E]">24 hours</option>
                    <option value="7d" className="bg-white dark:bg-[#1C1C1E]">7 days</option>
                    <option value="30d" className="bg-white dark:bg-[#1C1C1E]">30 days</option>
                  </select>
                </div>
              </div>

              {error && <p className="text-xs text-[#FF3B30] dark:text-[#FF453A]">{error}</p>}

              <button
                type="submit"
                disabled={creating}
                className="w-full py-2 rounded-[12px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white transition-colors cursor-pointer"
              >
                {creating ? 'Generating Link...' : 'Generate Share Link'}
              </button>
            </form>

            <div className="border-t border-black/[0.06] dark:border-white/[0.09] pt-3">
              <h3 className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] mb-2">
                Active & Past Share Links ({relevantShares.length})
              </h3>
              {relevantShares.length === 0 ? (
                <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                  No share links created for this {targetType} yet.
                </p>
              ) : (
                <div className="flex flex-col gap-2">
                  {relevantShares.map((s) => {
                    const shareUrl = `${window.location.origin}/s/${s.slug}`;
                    const expired = s.expiresAt ? new Date(s.expiresAt).getTime() < Date.now() : false;
                    return (
                      <div
                        key={s.id}
                        className="rounded-[14px] border border-black/[0.06] dark:border-white/[0.08] bg-black/[0.025] dark:bg-white/[0.04] p-2.5 flex flex-col gap-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11.5px] font-mono text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {shareUrl}
                          </span>
                          <div className="flex items-center gap-1 shrink-0">
                            {!s.isRevoked && !expired && (
                              <button
                                type="button"
                                onClick={() => void copyShareUrl(s.slug)}
                                className="px-2 py-1 rounded-[8px] bg-white dark:bg-[#2C2C2E] border border-black/[0.07] dark:border-white/[0.1] text-[11px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7] inline-flex items-center gap-1 cursor-pointer"
                              >
                                {copiedSlug === s.slug ? (
                                  <Check className="w-3 h-3 text-[#34C759]" />
                                ) : (
                                  <Copy className="w-3 h-3" />
                                )}
                                {copiedSlug === s.slug ? 'Copied' : 'Copy'}
                              </button>
                            )}
                            {!s.isRevoked && (
                              <button
                                type="button"
                                onClick={() => void handleRevoke(s.id)}
                                className="px-2 py-1 rounded-[8px] text-[11px] font-medium text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/10 inline-flex items-center gap-1 cursor-pointer"
                              >
                                <ShieldOff className="w-3 h-3" />
                                Revoke
                              </button>
                            )}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#98989D] tabular-nums">
                          <span>{s.hasPassword ? 'Password protected' : 'Public link'}</span>
                          {s.hasPassword && <Lock className="w-3 h-3 inline" />}
                          <span>·</span>
                          <span>{s.viewCount} views</span>
                          <span>·</span>
                          <span>
                            {s.isRevoked
                              ? 'Revoked'
                              : expired
                                ? 'Expired'
                                : s.expiresAt
                                  ? `Expires ${new Date(s.expiresAt).toLocaleDateString()}`
                                  : 'No expiration'}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </AppleSheet>
  );
};
