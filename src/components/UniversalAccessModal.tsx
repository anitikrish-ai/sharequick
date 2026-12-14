import React, { useRef, useState } from 'react';
import {
  Check,
  Cloud,
  Copy,
  Download,
  FileUp,
  Mail,
  Puzzle,
  RefreshCw,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { ExportFormat, Folder, SavedItem, UserAccount } from '../types.ts';
import type { EmailLog } from '../lib/syncEngine.ts';
import {
  exportItemsToCSV,
  exportItemsToHTMLBookmarks,
  exportItemsToJSON,
  exportItemsToMarkdown,
  exportItemsToTXT,
  parseImportContent,
} from '../lib/importExport.ts';
import { isSupabaseConfigured } from '../lib/supabase.ts';
import { deliverEmailToInboxCloud, signUpOrSignInCloud } from '../lib/syncEngine.ts';
import { AppleSheet } from './AppleSheet.tsx';

export type AccessModalTab = 'account' | 'email' | 'extensions' | 'importExport' | 'danger';

interface UniversalAccessModalProps {
  initialTab?: AccessModalTab;
  user: UserAccount | null;
  extensionToken: string | null;
  items: SavedItem[];
  folders: Folder[];
  emailLogs: EmailLog[];
  pendingCount: number;
  lastSyncedAt: string | null;
  onClose: () => void;
  onAuthSuccess: (user: UserAccount, token?: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onSyncNow: () => Promise<void>;
  onRotateEmailAlias: () => Promise<void>;
  onEmailCaptured: (item: SavedItem) => Promise<void>;
  onBulkImport: (
    folders: Array<{ name: string; color?: string }>,
    items: ReturnType<typeof parseImportContent>['items'],
  ) => Promise<number>;
  onRequestWipe: () => void;
}

export const UniversalAccessModal: React.FC<UniversalAccessModalProps> = ({
  initialTab = 'account',
  user,
  extensionToken,
  items,
  folders,
  emailLogs,
  pendingCount,
  lastSyncedAt,
  onClose,
  onAuthSuccess,
  onLogout,
  onSyncNow,
  onRotateEmailAlias,
  onEmailCaptured,
  onBulkImport,
  onRequestWipe,
}) => {
  const [tab, setTab] = useState<AccessModalTab>(initialTab);

  // Auth form state
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  // Email-to-Save test form
  const [emailFrom, setEmailFrom] = useState('notes@mydevice.com');
  const [emailSubject, setEmailSubject] = useState('');
  const [emailBody, setEmailBody] = useState('');
  const [emailSending, setEmailSending] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<string | null>(null);

  // Import state
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);

  const copyText = async (key: string, val: string) => {
    await navigator.clipboard.writeText(val);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
  };

  const handleAuthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthBusy(true);
    setAuthError(null);
    try {
      const { user: loggedUser, token } = await signUpOrSignInCloud({
        mode: authMode,
        email,
        password,
        displayName,
      });
      await onAuthSuccess(loggedUser, token);
      setPassword('');
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Authentication failed');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleSendTestEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !emailBody.trim()) return;
    setEmailSending(true);
    setEmailFeedback(null);
    try {
      const savedItem = await deliverEmailToInboxCloud(user, {
        from: emailFrom.trim() || user.email,
        subject: emailSubject.trim() || 'Email Note',
        text: emailBody.trim(),
      });
      await onEmailCaptured(savedItem);
      setEmailSubject('');
      setEmailBody('');
      setEmailFeedback('Saved to your QuickSave library from your private email inbox.');
    } catch (err) {
      setEmailFeedback(err instanceof Error ? err.message : 'Failed to process email');
    } finally {
      setEmailSending(false);
    }
  };

  const handleExport = (format: ExportFormat) => {
    let content = '';
    let ext = format;
    let mime = 'text/plain;charset=utf-8';
    if (format === 'json') {
      content = exportItemsToJSON(items, folders);
      mime = 'application/json;charset=utf-8';
    } else if (format === 'txt') {
      content = exportItemsToTXT(items, folders);
    } else if (format === 'csv') {
      content = exportItemsToCSV(items, folders);
      mime = 'text/csv;charset=utf-8';
    } else if (format === 'markdown') {
      content = exportItemsToMarkdown(items, folders);
      ext = 'md' as ExportFormat;
      mime = 'text/markdown;charset=utf-8';
    } else if (format === 'html') {
      content = exportItemsToHTMLBookmarks(items, folders);
      mime = 'text/html;charset=utf-8';
    }

    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `quicksave-export-${new Date().toISOString().slice(0, 10)}.${ext}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setImportStatus(null);
    try {
      const text = await file.text();
      const parsed = parseImportContent(text, file.name);
      if (parsed.items.length === 0) {
        setImportStatus('No valid items found in that file.');
        return;
      }
      const importedCount = await onBulkImport(parsed.folders, parsed.items);
      setImportStatus(`Imported ${importedCount} items from ${file.name}.`);
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Import failed');
    } finally {
      e.target.value = '';
    }
  };

  const bookmarkletHref = `javascript:(()=>{window.open('${typeof window !== 'undefined' ? window.location.origin : ''}/share?title='+encodeURIComponent(document.title)+'&url='+encodeURIComponent(location.href)+'&text='+encodeURIComponent(window.getSelection().toString()),'_blank','noopener,width=520,height=640');})();`;

  return (
    <AppleSheet labelledBy="universal-access-heading" maxWidthClass="max-w-2xl" onClose={onClose}>
      <div className="flex items-center justify-between px-4 sm:px-5 py-3 border-b border-black/[0.06] dark:border-white/[0.09] shrink-0">
        <h2 id="universal-access-heading" className="text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7]">
          Sync, Universal Access & Data
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close settings"
          className="w-7 h-7 rounded-full bg-black/[0.06] dark:bg-white/[0.1] flex items-center justify-center text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Segmented Navigation Bar */}
      <div
        role="tablist"
        aria-label="Settings sections"
        className="flex items-center gap-1 px-4 sm:px-5 py-2 border-b border-black/[0.06] dark:border-white/[0.09] overflow-x-auto shrink-0 bg-black/[0.025] dark:bg-white/[0.03]"
      >
        {(
          [
            { id: 'account', label: 'Account & Sync', Icon: Cloud },
            { id: 'email', label: 'Email-to-Save', Icon: Mail },
            { id: 'extensions', label: 'Extensions & Mobile', Icon: Puzzle },
            { id: 'importExport', label: 'Import, Export & ZIP', Icon: FileUp },
            { id: 'danger', label: 'Clear All Data', Icon: ShieldAlert },
          ] as const
        ).map(({ id, label, Icon }) => (
          <button
            key={id}
            role="tab"
            type="button"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
              tab === id
                ? id === 'danger'
                  ? 'bg-[#FF3B30] text-white shadow-sm'
                  : 'bg-white dark:bg-[#2C2C2E] text-[#007AFF] dark:text-[#0A84FF] shadow-sm'
                : id === 'danger'
                  ? 'text-[#FF3B30] dark:text-[#FF453A] hover:bg-[#FF3B30]/10'
                  : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
            }`}
          >
            <Icon className="w-3.5 h-3.5" aria-hidden="true" />
            {label}
          </button>
        ))}
      </div>

      <div className="p-4 sm:p-5 overflow-y-auto flex-1 space-y-3.5">
        {/* TAB 1: ACCOUNT & SYNC */}
        {tab === 'account' && (
          <div className="space-y-3.5">
            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 bg-black/[0.025] dark:bg-white/[0.04]">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-xs font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {user ? `Signed in as ${user.displayName}` : 'Local IndexedDB Mode'}
                  </h3>
                  <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D] mt-0.5 tabular-nums">
                    {user
                      ? `${user.email} · Engine: ${user.provider === 'supabase' ? 'Supabase + IndexedDB' : 'Built-in SQLite + IndexedDB'} · ${pendingCount} pending`
                      : `Stored locally in IndexedDB. Sign in to sync across browsers, devices, email, and extensions.`}
                  </p>
                  {lastSyncedAt && (
                    <p className="text-[11px] text-[#86868B] mt-0.5 tabular-nums">
                      Last synced: {new Date(lastSyncedAt).toLocaleTimeString()}
                    </p>
                  )}
                </div>

                {user && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        setSyncing(true);
                        try {
                          await onSyncNow();
                        } finally {
                          setSyncing(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] bg-white dark:bg-[#2C2C2E] text-xs font-medium cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                      Sync Now
                    </button>
                    <button
                      type="button"
                      onClick={() => void onLogout()}
                      className="px-2.5 py-1.5 rounded-[10px] text-xs font-medium text-[#6E6E73] dark:text-[#98989D] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] cursor-pointer"
                    >
                      Sign Out
                    </button>
                  </div>
                )}
              </div>
            </div>

            {!user && (
              <form
                onSubmit={handleAuthSubmit}
                className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold">
                    {authMode === 'register' ? 'Create Cloud Sync Account' : 'Sign In to Cloud Sync'}
                  </h3>
                  <div className="flex items-center gap-0.5 p-0.5 rounded-[9px] bg-black/[0.05] dark:bg-white/[0.08] text-xs">
                    <button
                      type="button"
                      onClick={() => setAuthMode('register')}
                      className={`px-2 py-1 rounded-[7px] cursor-pointer ${
                        authMode === 'register'
                          ? 'bg-white dark:bg-[#2C2C2E] text-[#007AFF] dark:text-[#0A84FF] font-medium shadow-sm'
                          : 'text-[#6E6E73] dark:text-[#98989D]'
                      }`}
                    >
                      Create Account
                    </button>
                    <button
                      type="button"
                      onClick={() => setAuthMode('login')}
                      className={`px-2 py-1 rounded-[7px] cursor-pointer ${
                        authMode === 'login'
                          ? 'bg-white dark:bg-[#2C2C2E] text-[#007AFF] dark:text-[#0A84FF] font-medium shadow-sm'
                          : 'text-[#6E6E73] dark:text-[#98989D]'
                      }`}
                    >
                      Sign In
                    </button>
                  </div>
                </div>

                {authMode === 'register' && (
                  <div>
                    <label htmlFor="auth-display-name" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                      Display Name
                    </label>
                    <input
                      id="auth-display-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="Alex"
                      className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                    />
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="auth-email" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                      Email
                    </label>
                    <input
                      id="auth-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                    />
                  </div>
                  <div>
                    <label htmlFor="auth-password" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                      Password
                    </label>
                    <input
                      id="auth-password"
                      type="password"
                      required
                      minLength={6}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 6 characters"
                      className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {authError && <p className="text-xs text-[#FF3B30] dark:text-[#FF453A]">{authError}</p>}

                <button
                  type="submit"
                  disabled={authBusy}
                  className="w-full py-2 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white cursor-pointer"
                >
                  {authBusy
                    ? 'Please wait...'
                    : authMode === 'register'
                      ? 'Create Account & Sync Library'
                      : 'Sign In & Sync'}
                </button>
              </form>
            )}

            <div className="rounded-[14px] border border-black/[0.06] dark:border-white/[0.08] p-3 text-xs text-[#6E6E73] dark:text-[#98989D] leading-relaxed">
              <strong className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">Supabase Cloud Sync:</strong>{' '}
              {isSupabaseConfigured
                ? 'Connected directly to your Supabase project via VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY.'
                : 'Ready for deployment credentials — add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in Secrets (or .env) and run supabase/schema.sql. Currently using built-in local sync.'}
            </div>
          </div>
        )}

        {/* TAB 2: EMAIL-TO-SAVE */}
        {tab === 'email' && (
          <div className="space-y-3.5">
            {!user ? (
              <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 text-xs text-[#3A3A3C] dark:text-[#D1D1D6]">
                Sign in on the <strong>Account & Sync</strong> tab to receive your unique private email-to-save address.
              </div>
            ) : (
              <>
                <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5">
                  <div>
                    <h3 className="text-xs font-semibold">Your Private Email-to-Save Address</h3>
                    <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                      Forward newsletters, links, or text notes to this private address to save them automatically.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <code className="flex-1 min-w-[200px] rounded-[11px] bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.06] dark:border-white/[0.09] px-3 py-1.5 text-xs font-mono text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {user.emailAlias}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText('alias', user.emailAlias)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium cursor-pointer"
                    >
                      {copiedKey === 'alias' ? <Check className="w-3.5 h-3.5 text-[#34C759]" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'alias' ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => void onRotateEmailAlias()}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                      Rotate
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={handleSendTestEmail}
                  className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5"
                >
                  <h3 className="text-xs font-semibold">Send Email Directly to Inbox</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="email-from" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                        From
                      </label>
                      <input
                        id="email-from"
                        type="email"
                        value={emailFrom}
                        onChange={(e) => setEmailFrom(e.target.value)}
                        className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label htmlFor="email-subject" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                        Subject (becomes Title)
                      </label>
                      <input
                        id="email-subject"
                        type="text"
                        value={emailSubject}
                        onChange={(e) => setEmailSubject(e.target.value)}
                        placeholder="Weekend Reading List"
                        className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div>
                    <label htmlFor="email-body" className="block text-xs font-medium text-[#6E6E73] dark:text-[#98989D] mb-1">
                      Message Body or URL
                    </label>
                    <textarea
                      id="email-body"
                      rows={2}
                      required
                      value={emailBody}
                      onChange={(e) => setEmailBody(e.target.value)}
                      placeholder="Paste an email body or link..."
                      className="w-full rounded-[11px] border border-black/[0.07] dark:border-white/[0.1] bg-black/[0.03] dark:bg-white/[0.05] px-3 py-1.5 text-xs"
                    />
                  </div>
                  {emailFeedback && <p className="text-xs text-[#007AFF] dark:text-[#0A84FF]">{emailFeedback}</p>}
                  <button
                    type="submit"
                    disabled={emailSending}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {emailSending ? 'Delivering...' : 'Deliver to Private Inbox'}
                  </button>
                </form>

                {emailLogs.length > 0 && (
                  <div className="space-y-1">
                    <h4 className="text-xs font-semibold text-[#6E6E73] dark:text-[#98989D]">
                      Recent Inbound Emails ({emailLogs.length})
                    </h4>
                    {emailLogs.slice(0, 5).map((log) => (
                      <div
                        key={log.id}
                        className="flex items-center justify-between text-xs py-1.5 border-b border-black/[0.05] dark:border-white/[0.07]"
                      >
                        <span className="truncate font-medium">{log.subject}</span>
                        <span className="text-[#86868B] shrink-0 tabular-nums">
                          {log.fromEmail} · {new Date(log.receivedAt).toLocaleDateString()}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 3: EXTENSIONS & MOBILE */}
        {tab === 'extensions' && (
          <div className="space-y-3.5">
            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                <div>
                  <h3 className="text-xs font-semibold">Browser Extension (Manifest V3)</h3>
                  <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                    Works on Chrome, Edge, Brave, and Firefox MV3. Save active tabs, selected text, or links in one click.
                  </p>
                </div>
                <a
                  href="/api/bundle/extension.zip"
                  download="quicksave-extension-mv3.zip"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Extension ZIP
                </a>
              </div>

              {extensionToken && (
                <div className="pt-2 border-t border-black/[0.06] dark:border-white/[0.08] space-y-1">
                  <p className="text-[11.5px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                    Extension Connection Token:
                  </p>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 truncate rounded-[10px] bg-black/[0.04] dark:bg-white/[0.06] px-2.5 py-1 text-xs font-mono">
                      {extensionToken}
                    </code>
                    <button
                      type="button"
                      onClick={() => void copyText('ext-token', extensionToken)}
                      className="px-2.5 py-1 rounded-[9px] border border-black/[0.08] dark:border-white/[0.12] text-xs font-medium cursor-pointer"
                    >
                      {copiedKey === 'ext-token' ? 'Copied' : 'Copy Token'}
                    </button>
                  </div>
                </div>
              )}

              <ol className="list-decimal pl-5 text-[11.5px] text-[#6E6E73] dark:text-[#98989D] space-y-0.5">
                <li>Download and unzip <code>quicksave-extension-mv3.zip</code>.</li>
                <li>Open <code>chrome://extensions</code> (or <code>edge://extensions</code> / <code>brave://extensions</code>) and enable Developer Mode.</li>
                <li>Click <strong>Load unpacked</strong> and select the unzipped folder.</li>
              </ol>
            </div>

            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2">
              <h3 className="text-xs font-semibold">Mobile Share Menu & Bookmarklet</h3>
              <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
                Install QuickSave as a PWA on Android or iOS to appear in your device Share Sheet (<code>/share</code>), or drag this bookmarklet to your bar:
              </p>
              <div>
                <a
                  href={bookmarkletHref}
                  onClick={(e) => e.preventDefault()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] border border-[#007AFF]/25 bg-[#007AFF]/8 text-xs font-semibold text-[#007AFF] dark:text-[#0A84FF]"
                >
                  + Save to QuickSave (Drag to Bookmarks Bar)
                </a>
              </div>
            </div>
          </div>
        )}

        {/* TAB 4: IMPORT, EXPORT & DEPLOYABLE ZIP */}
        {tab === 'importExport' && (
          <div className="space-y-3.5">
            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2.5">
              <h3 className="text-xs font-semibold">Export & Backup Library</h3>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    { id: 'json', label: 'JSON Backup' },
                    { id: 'html', label: 'HTML Bookmarks' },
                    { id: 'markdown', label: 'Markdown (.md)' },
                    { id: 'csv', label: 'CSV' },
                    { id: 'txt', label: 'Plain Text (.txt)' },
                  ] as const
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => handleExport(fmt.id)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] border border-black/[0.08] dark:border-white/[0.12] hover:bg-black/[0.04] dark:hover:bg-white/[0.07] text-xs font-medium cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 space-y-2">
              <h3 className="text-xs font-semibold">Bulk Import & Restore</h3>
              <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
                Import Chrome/Firefox HTML bookmarks, QuickSave JSON, Markdown, CSV, or TXT files.
              </p>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.html,.htm,.md,.markdown,.csv,.txt"
                onChange={(e) => void handleFileImport(e)}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[11px] bg-[#1D1D1F] dark:bg-[#F5F5F7] text-white dark:text-[#1D1D1F] text-xs font-semibold cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                Choose File to Import
              </button>
              {importStatus && <p className="text-xs text-[#007AFF] dark:text-[#0A84FF]">{importStatus}</p>}
            </div>

            <div className="rounded-[16px] border border-black/[0.06] dark:border-white/[0.08] p-3.5 flex flex-wrap items-center justify-between gap-2.5">
              <div>
                <h3 className="text-xs font-semibold">Ready-to-Deploy Complete Source ZIP</h3>
                <p className="text-[11.5px] text-[#6E6E73] dark:text-[#98989D] mt-0.5">
                  Full web app, sync server, Supabase schema + Edge Function, MV3 extension, Dockerfile, and README.
                </p>
              </div>
              <a
                href="/api/bundle/project.zip"
                download="quicksave-ready-to-deploy.zip"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                Download Deploy ZIP
              </a>
            </div>
          </div>
        )}

        {/* TAB 5: CLEAR ALL DATA / ERASE WHOLE EXISTENCE */}
        {tab === 'danger' && (
          <div className="rounded-[16px] border border-[#FF3B30]/25 bg-[#FF3B30]/[0.06] p-4 space-y-2.5">
            <div className="flex items-center gap-2 text-[#FF3B30] dark:text-[#FF453A]">
              <ShieldAlert className="w-4 h-4" />
              <h3 className="text-xs font-semibold">Clear Related Info, Data & Account</h3>
            </div>
            <p className="text-xs text-[#3A3A3C] dark:text-[#D1D1D6] leading-relaxed">
              Completely erase everything saved in QuickSave — including all links, text notes, folders, shared links, email-to-save history, local IndexedDB storage, cached data, and your cloud account.
            </p>
            <button
              type="button"
              onClick={onRequestWipe}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-[11px] bg-[#FF3B30] hover:bg-[#E02E24] dark:bg-[#FF453A] text-xs font-semibold text-white cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear All Data & Delete Existence...
            </button>
          </div>
        )}
      </div>
    </AppleSheet>
  );
};
