import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'motion/react';
import {
  ChevronUp,
  FolderPlus,
  LayoutGrid,
  List,
  Moon,
  Search,
  Settings2,
  Share2,
  Sun,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  Folder,
  NavFilter,
  SavedItem,
  ShareLink,
  UserAccount,
  ViewMode,
} from './types.ts';
import { detectContent } from './lib/detection.ts';
import type { parseImportContent } from './lib/importExport.ts';
import {
  idbGetAllFolders,
  idbGetAllItems,
  idbGetSettings,
  idbPutFolders,
  idbPutItems,
  idbSaveSettings,
} from './lib/idb.ts';
import {
  ensureSeededLocalData,
  fetchCurrentAccount,
  flushPendingSyncQueue,
  mergeFoldersLWW,
  mergeLibrariesLWW,
  pullRemoteLibrary,
  pushChangesToCloud,
  rotateEmailAliasCloud,
  saveFolderLocalAndSync,
  saveItemLocalAndSync,
  signOutCloud,
  subscribeSupabaseRealtime,
  wipeWholeExistence,
  type EmailLog,
} from './lib/syncEngine.ts';
import { getSupabaseClient, isSupabaseConfigured } from './lib/supabase.ts';
import { useOnlineStatus } from './hooks/usePWAInstall.ts';
import { QuickCaptureBar } from './components/QuickCaptureBar.tsx';
import { ItemCard } from './components/ItemCard.tsx';
import { ItemDetailModal } from './components/ItemDetailModal.tsx';
import { ShareModal } from './components/ShareModal.tsx';
import { PublicShareView } from './components/PublicShareView.tsx';
import { UniversalAccessModal, type AccessModalTab } from './components/UniversalAccessModal.tsx';
import { WipeConfirmDialog } from './components/WipeConfirmDialog.tsx';
import { PWAInstallButton } from './components/PWAInstallButton.tsx';
import { BrandLogo } from './components/BrandLogo.tsx';

const FOLDER_COLORS = ['#007AFF', '#0A84FF', '#32ADE6', '#34C759', '#5856D6', '#007AFF'];

export default function App() {
  const isOnline = useOnlineStatus();

  const [routePath, setRoutePath] = useState(() =>
    typeof window !== 'undefined' ? window.location.pathname : '/',
  );

  // Core data state
  const [items, setItems] = useState<SavedItem[]>([]);
  const [folders, setFolders] = useState<Folder[]>([]);
  const [shares, setShares] = useState<ShareLink[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailLog[]>([]);
  const [user, setUser] = useState<UserAccount | null>(null);
  const [extensionToken, setExtensionToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  // UI preferences
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof window !== 'undefined') {
      try {
        const stored = window.localStorage.getItem('quicksave-theme');
        if (stored === 'dark' || stored === 'light') return stored;
      } catch {
        // Storage restricted in embedded/private webviews
      }
    }
    return 'light';
  });
  const [viewMode, setViewMode] = useState<ViewMode>('list');
  const [autoSavePaste, setAutoSavePaste] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);

  // Minimal filters
  const [navFilter, setNavFilter] = useState<NavFilter>('all');
  const [activeFolderId, setActiveFolderId] = useState<string | null>(null);
  const [activeTag, setActiveTag] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Inline folder creation
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  // Modals
  const [editingItem, setEditingItem] = useState<SavedItem | null>(null);
  const [shareTarget, setShareTarget] = useState<{
    type: 'item' | 'folder';
    id: string;
    title: string;
  } | null>(null);
  const [accessModalTab, setAccessModalTab] = useState<AccessModalTab | null>(null);
  const [showWipeDialog, setShowWipeDialog] = useState(false);
  const [shareTargetBanner, setShareTargetBanner] = useState<string | null>(null);
  const [dockExpanded, setDockExpanded] = useState(false);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const broadcastRef = useRef<BroadcastChannel | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    try {
      window.localStorage.setItem('quicksave-theme', theme);
    } catch {
      // Storage restricted in embedded/private webviews
    }
  }, [theme]);

  useEffect(() => {
    const onPop = () => setRoutePath(window.location.pathname);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const notifyOtherTabs = useCallback(() => {
    try {
      broadcastRef.current?.postMessage({ type: 'refresh', ts: Date.now() });
    } catch {
      // BroadcastChannel unavailable
    }
  }, []);

  const syncWithCloud = useCallback(async (account: UserAccount | null) => {
    if (!account) return;
    try {
      await flushPendingSyncQueue(account);
      const remote = await pullRemoteLibrary(account);
      const localItems = await idbGetAllItems();
      const localFolders = await idbGetAllFolders();

      const mergedItems = mergeLibrariesLWW(localItems, remote.items);
      const mergedFolders = mergeFoldersLWW(localFolders, remote.folders);

      await idbPutItems(mergedItems);
      await idbPutFolders(mergedFolders);

      setItems(mergedItems);
      setFolders(mergedFolders);
      setShares(remote.shares);
      setEmailLogs(remote.emailLogs);
      setLastSyncedAt(new Date().toISOString());
    } catch {
      // Offline or network hiccup — local IndexedDB remains active
    }
  }, []);

  const libraryInitializedRef = useRef(false);

  useEffect(() => {
    if (routePath.startsWith('/s/') || libraryInitializedRef.current) return;
    let active = true;

    async function init() {
      try {
        const [settings, localData] = await Promise.all([
          idbGetSettings(),
          ensureSeededLocalData(),
        ]);

        if (!active) return;
        setViewMode(settings.viewMode);
        setAutoSavePaste(settings.autoSaveClipboard);
        setLastSyncedAt(settings.lastSyncedAt);
        setItems(localData.items);
        setFolders(localData.folders);

        const accountRes = await fetchCurrentAccount();
        if (!active) return;
        if (accountRes.user) {
          setUser(accountRes.user);
          setExtensionToken(accountRes.extensionToken ?? null);
          await syncWithCloud(accountRes.user);
        }

        if (window.location.pathname === '/share') {
          const params = new URLSearchParams(window.location.search);
          const sharedUrl = params.get('url') ?? '';
          const sharedText = params.get('text') ?? '';
          const sharedTitle = params.get('title') ?? '';
          const combined = sharedUrl || sharedText || sharedTitle;
          if (combined.trim()) {
            const detected = detectContent(combined, sharedTitle || undefined);
            const now = new Date().toISOString();
            const newItem: SavedItem = {
              id: crypto.randomUUID(),
              userId: accountRes.user?.id ?? 'local',
              title: detected.title,
              content:
                sharedUrl && sharedText && sharedText !== sharedUrl
                  ? `${sharedUrl}\n\n${sharedText}`
                  : detected.content,
              url: detected.url,
              domain: detected.domain,
              type: detected.type,
              language: null,
              tags: detected.tags,
              folderId: null,
              isPinned: false,
              isFavorite: false,
              isArchived: false,
              contentHash: detected.contentHash,
              source: 'share',
              createdAt: now,
              updatedAt: now,
              deletedAt: null,
              syncStatus: accountRes.user ? 'pending' : 'synced',
            };
            const saved = await saveItemLocalAndSync(newItem, accountRes.user ?? null);
            setItems((prev) => [saved, ...prev.filter((i) => i.id !== saved.id)]);
            setShareTargetBanner(`Saved: "${saved.title}"`);
          }
          window.history.replaceState({}, '', '/');
          setRoutePath('/');
        }
        if (active) libraryInitializedRef.current = true;
      } catch {
        // Resilient fallback if IndexedDB or initial sync is unavailable
      } finally {
        if (active) setLoading(false);
      }
    }

    void init();
    return () => {
      active = false;
    };
  }, [routePath, syncWithCloud]);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const supabase = getSupabaseClient();
    if (!supabase) return;

    const { data: sub } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED') {
        const accountRes = await fetchCurrentAccount();
        if (accountRes.user) {
          setUser(accountRes.user);
          setExtensionToken(accountRes.extensionToken ?? session?.access_token ?? null);
          await syncWithCloud(accountRes.user);
        }
        if (window.location.hash.includes('access_token=')) {
          window.history.replaceState({}, '', window.location.pathname + window.location.search);
        }
      } else if (event === 'SIGNED_OUT') {
        setUser(null);
        setExtensionToken(null);
      }
    });

    return () => {
      sub.subscription.unsubscribe();
    };
  }, [syncWithCloud]);

  useEffect(() => {
    void idbSaveSettings({
      theme,
      viewMode,
      autoSaveClipboard: autoSavePaste,
      lastSyncedAt,
    });
  }, [theme, viewMode, autoSavePaste, lastSyncedAt]);

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return;
    const channel = new BroadcastChannel('quicksave-sync');
    broadcastRef.current = channel;
    channel.onmessage = async () => {
      const [freshItems, freshFolders] = await Promise.all([
        idbGetAllItems(),
        idbGetAllFolders(),
      ]);
      setItems(freshItems);
      setFolders(freshFolders);
    };
    return () => {
      channel.close();
      broadcastRef.current = null;
    };
  }, []);

  // Live sync stream (Cloud SQLite SSE or Supabase Realtime)
  useEffect(() => {
    if (!user || !isOnline) return;
    if (user.provider === 'supabase') {
      return subscribeSupabaseRealtime(user, () => {
        void syncWithCloud(user);
      });
    }

    const es = new EventSource('/api/sync/stream', { withCredentials: true });
    es.addEventListener('sync', () => {
      void syncWithCloud(user);
    });
    es.addEventListener('wiped', async () => {
      await wipeWholeExistence(null, 'DELETE EVERYTHING').catch(() => {});
      setUser(null);
      setItems([]);
      setFolders([]);
      setShares([]);
      setEmailLogs([]);
    });
    return () => {
      es.close();
    };
  }, [user, isOnline, syncWithCloud]);

  useEffect(() => {
    if (isOnline && user) {
      void syncWithCloud(user);
    }
  }, [isOnline, user, syncWithCloud]);

  const handleQuickSave = async (payload: {
    rawContent: string;
    customTitle?: string;
    folderId: string | null;
    allowDuplicate?: boolean;
    source: 'web' | 'paste';
  }) => {
    const detected = detectContent(payload.rawContent, payload.customTitle);
    const now = new Date().toISOString();
    const newItem: SavedItem = {
      id: crypto.randomUUID(),
      userId: user?.id ?? 'local',
      title: detected.title,
      content: detected.content,
      url: detected.url,
      domain: detected.domain,
      type: detected.type,
      language: null,
      tags: detected.tags,
      folderId: payload.folderId,
      isPinned: false,
      isFavorite: false,
      isArchived: false,
      contentHash: detected.contentHash,
      source: payload.source,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: user ? 'pending' : 'synced',
    };

    const saved = await saveItemLocalAndSync(newItem, user);
    setItems((prev) => [saved, ...prev]);

    // If user is on an opposite category tab, switch smoothly to All so the new save is visible
    if (
      (navFilter === 'links' && saved.type !== 'link') ||
      (navFilter === 'notes' && saved.type === 'link') ||
      navFilter === 'pinned' ||
      navFilter === 'archived'
    ) {
      setNavFilter('all');
    }

    notifyOtherTabs();
  };

  const handleUpdateItem = useCallback(async (updated: SavedItem) => {
    const stamped = {
      ...updated,
      type: updated.type === 'link' ? ('link' as const) : ('note' as const),
      language: null,
      updatedAt: new Date().toISOString(),
    };
    const saved = await saveItemLocalAndSync(stamped, user);
    setItems((prev) => prev.map((i) => (i.id === saved.id ? saved : i)));
    notifyOtherTabs();
  }, [notifyOtherTabs, user]);

  const handleDeleteItem = useCallback(async (item: SavedItem) => {
    const now = new Date().toISOString();
    const tombstoned: SavedItem = { ...item, deletedAt: now, updatedAt: now };
    setItems((prev) => prev.map((i) => (i.id === item.id ? tombstoned : i)));
    await saveItemLocalAndSync(tombstoned, user);
    notifyOtherTabs();
  }, [notifyOtherTabs, user]);

  const handleOpenItem = useCallback((it: SavedItem) => setEditingItem(it), []);
  const handleTogglePin = useCallback((it: SavedItem) => {
    void handleUpdateItem({ ...it, isPinned: !it.isPinned });
  }, [handleUpdateItem]);
  const handleDeleteCard = useCallback((it: SavedItem) => {
    void handleDeleteItem(it);
  }, [handleDeleteItem]);
  const handleShareItem = useCallback((it: SavedItem) => {
    setShareTarget({ type: 'item', id: it.id, title: it.title });
  }, []);
  const handleTagClick = useCallback((tag: string) => setActiveTag(tag), []);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = newFolderName.trim();
    if (!name) return;
    const now = new Date().toISOString();
    const folder: Folder = {
      id: crypto.randomUUID(),
      userId: user?.id ?? 'local',
      name,
      color: FOLDER_COLORS[folders.length % FOLDER_COLORS.length],
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    setFolders((prev) => [...prev, folder]);
    setActiveFolderId(folder.id);
    setNewFolderName('');
    setCreatingFolder(false);
    await saveFolderLocalAndSync(folder, user);
    notifyOtherTabs();
  };

  const handleBulkImport = async (
    importedFolders: Array<{ name: string; color?: string }>,
    importedItems: ReturnType<typeof parseImportContent>['items'],
  ): Promise<number> => {
    const now = new Date().toISOString();
    const activeFolders = folders.filter((f) => !f.deletedAt);
    const folderNameToId = new Map(activeFolders.map((f) => [f.name.toLowerCase(), f.id]));
    const createdFolders: Folder[] = [];

    for (const f of importedFolders) {
      const key = f.name.toLowerCase();
      if (!folderNameToId.has(key)) {
        const nf: Folder = {
          id: crypto.randomUUID(),
          userId: user?.id ?? 'local',
          name: f.name,
          color: f.color ?? FOLDER_COLORS[(activeFolders.length + createdFolders.length) % FOLDER_COLORS.length],
          createdAt: now,
          updatedAt: now,
          deletedAt: null,
        };
        folderNameToId.set(key, nf.id);
        createdFolders.push(nf);
      }
    }

    const newItems: SavedItem[] = [];
    const existingHashes = new Set(items.filter((i) => !i.deletedAt).map((i) => i.contentHash));

    for (const raw of importedItems) {
      const detected = detectContent(raw.content, raw.title);
      if (existingHashes.has(detected.contentHash)) continue;
      existingHashes.add(detected.contentHash);

      const folderId = raw.folderName
        ? folderNameToId.get(raw.folderName.toLowerCase()) ?? null
        : null;
      const item: SavedItem = {
        id: crypto.randomUUID(),
        userId: user?.id ?? 'local',
        title: raw.title || detected.title,
        content: detected.content,
        url: raw.url ?? detected.url,
        domain: detected.domain,
        type: detected.type,
        language: null,
        tags: raw.tags && raw.tags.length > 0 ? raw.tags : detected.tags,
        folderId,
        isPinned: Boolean(raw.isPinned),
        isFavorite: Boolean(raw.isFavorite),
        isArchived: false,
        contentHash: detected.contentHash,
        source: 'import',
        createdAt: raw.createdAt ?? now,
        updatedAt: now,
        deletedAt: null,
        syncStatus: user ? 'pending' : 'synced',
      };
      newItems.push(item);
    }

    for (const f of createdFolders) {
      await saveFolderLocalAndSync(f, user);
    }
    for (const item of newItems) {
      await saveItemLocalAndSync(item, user);
    }

    setFolders((prev) => [...prev, ...createdFolders]);
    setItems((prev) => [...newItems, ...prev]);
    notifyOtherTabs();
    return newItems.length;
  };

  const handleWipeAll = async (confirmationPhrase: string) => {
    await wipeWholeExistence(user, confirmationPhrase);
    setUser(null);
    setExtensionToken(null);
    setItems([]);
    setFolders([]);
    setShares([]);
    setEmailLogs([]);
    setActiveFolderId(null);
    setActiveTag(null);
    setNavFilter('all');
    setSearchQuery('');
    setAccessModalTab(null);
    notifyOtherTabs();
  };

  // Computed views (declared unconditionally before any early return)
  const activeItems = useMemo(() => items.filter((i) => !i.deletedAt), [items]);
  const activeFolders = useMemo(() => folders.filter((f) => !f.deletedAt), [folders]);
  const folderMap = useMemo(() => new Map(activeFolders.map((f) => [f.id, f])), [activeFolders]);

  const counts = useMemo(() => {
    const nonArchived = activeItems.filter((i) => !i.isArchived);
    return {
      all: nonArchived.length,
      links: nonArchived.filter((i) => i.type === 'link').length,
      notes: nonArchived.filter((i) => i.type !== 'link').length,
      pinned: nonArchived.filter((i) => i.isPinned).length,
      pending: activeItems.filter((i) => i.syncStatus === 'pending').length,
    };
  }, [activeItems]);

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredItems = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return activeItems.filter((item) => {
      if (navFilter === 'archived') {
        if (!item.isArchived) return false;
      } else {
        if (item.isArchived) return false;
        if (navFilter === 'links' && item.type !== 'link') return false;
        if (navFilter === 'notes' && item.type === 'link') return false;
        if (navFilter === 'pinned' && !item.isPinned) return false;
      }

      if (activeFolderId && item.folderId !== activeFolderId) return false;
      if (activeTag && !item.tags.includes(activeTag)) return false;

      if (q) {
        const haystack = `${item.title}\n${item.content}\n${item.url ?? ''}\n${item.domain ?? ''}\n${item.tags.join(' ')}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }

      return true;
    });
  }, [activeItems, navFilter, activeFolderId, activeTag, deferredSearchQuery]);

  const pinnedVisible = useMemo(
    () => (navFilter === 'all' ? filteredItems.filter((i) => i.isPinned) : []),
    [filteredItems, navFilter],
  );
  const regularVisible = useMemo(
    () => (navFilter === 'all' ? filteredItems.filter((i) => !i.isPinned) : filteredItems),
    [filteredItems, navFilter],
  );

  // Public share route rendering (/s/:slug)
  if (routePath.startsWith('/s/')) {
    const rawSlug = routePath.slice(3).split('/')[0] ?? '';
    let slug = rawSlug.trim();
    try {
      slug = decodeURIComponent(slug);
    } catch {
      // Keep raw slug if percent-decoding fails
    }
    return (
      <PublicShareView
        slug={slug}
        onBackHome={() => {
          window.history.pushState({}, '', '/');
          setRoutePath('/');
        }}
      />
    );
  }

  return (
    <MotionConfig reducedMotion="user">
      <div className="min-h-screen flex flex-col bg-[#F5F5F7] dark:bg-black text-[#1D1D1F] dark:text-[#F5F5F7] transition-colors">
        {/* Ultra-calm zero-blur CSS radial ambient radiance */}
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-x-0 top-0 h-64 bg-[radial-gradient(ellipse_65%_85%_at_50%_-15%,rgba(0,122,255,0.085),transparent_72%)] dark:bg-[radial-gradient(ellipse_65%_85%_at_50%_-15%,rgba(10,132,255,0.14),transparent_72%)]"
        />

        {/* Calm Native Apple Translucent Top Bar */}
        <header className="sticky top-0 z-30 border-b border-black/[0.06] dark:border-white/[0.09] qs-glass-chrome">
          <div className="max-w-4xl mx-auto px-3 sm:px-5 h-12 flex items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => {
                setNavFilter('all');
                setActiveFolderId(null);
                setActiveTag(null);
                setSearchQuery('');
              }}
              className="flex items-center gap-2 text-left cursor-pointer whitespace-nowrap shrink-0"
            >
              <BrandLogo size="sm" />
              <span className="font-display text-[15px] sm:text-base font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                QuickSave
              </span>
            </button>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
                aria-label={theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-[11px] border border-black/[0.07] dark:border-white/[0.11] bg-white/80 dark:bg-[#1C1C1E]/80 text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] transition-colors cursor-pointer"
              >
                {theme === 'light' ? <Moon className="w-3.5 h-3.5" /> : <Sun className="w-3.5 h-3.5" />}
              </button>

              <PWAInstallButton />

              <button
                type="button"
                onClick={() => setAccessModalTab('account')}
                className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] dark:hover:bg-[#1E8EFF] text-white text-xs font-semibold shadow-sm active:scale-[0.98] transition-all whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Settings2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{user ? user.displayName : 'Sync & Access'}</span>
              </button>
            </div>
          </div>
        </header>

        {/* Compact Centered Workspace */}
        <main className="relative flex-1 w-full max-w-4xl mx-auto px-3 sm:px-5 pt-4 pb-6 space-y-3.5">
          {!isOnline && (
            <div
              role="status"
              className="flex items-center gap-2 rounded-[14px] border border-amber-400/40 dark:border-amber-500/30 bg-amber-500/12 px-3.5 py-2 text-xs font-medium text-amber-900 dark:text-amber-200"
            >
              <WifiOff className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              Offline mode — new saves are stored locally and sync automatically when online.
            </div>
          )}

          {shareTargetBanner && (
            <div
              role="status"
              className="flex items-center justify-between gap-2 rounded-[14px] border border-[#007AFF]/25 bg-[#007AFF]/10 px-3.5 py-2 text-xs font-medium text-[#007AFF] dark:text-[#64D2FF]"
            >
              <span>{shareTargetBanner}</span>
              <button
                type="button"
                onClick={() => setShareTargetBanner(null)}
                aria-label="Dismiss notification"
                className="p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Primary Focal Capture Box */}
          <QuickCaptureBar
            items={items}
            folders={folders}
            activeFolderId={activeFolderId}
            autoSavePaste={autoSavePaste}
            onToggleAutoSavePaste={() => setAutoSavePaste((v) => !v)}
            onSave={handleQuickSave}
            onOpenItem={(item) => setEditingItem(item)}
          />

          {/* Apple UISegmentedControl & Search Toolbar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-0.5 p-[3px] rounded-[12px] bg-black/[0.05] dark:bg-white/[0.08] overflow-x-auto">
              {(
                [
                  { id: 'all', label: 'All', count: counts.all },
                  { id: 'links', label: 'Links', count: counts.links },
                  { id: 'notes', label: 'Text', count: counts.notes },
                  { id: 'pinned', label: 'Pinned', count: counts.pinned },
                ] as const
              ).map(({ id, label, count }) => {
                const isActive = navFilter === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setNavFilter(id)}
                    className={`relative inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[9px] text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      isActive
                        ? 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                        : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                    }`}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="quicksave-segment-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                        aria-hidden="true"
                        className="absolute inset-0 rounded-[9px] bg-white dark:bg-[#2C2C2E] shadow-[0_1px_3px_rgba(0,0,0,0.1)]"
                      />
                    )}
                    <span className="relative z-10">{label}</span>
                    <span
                      className={`relative z-10 tabular-nums ${
                        isActive
                          ? 'text-[#007AFF] dark:text-[#0A84FF] font-semibold'
                          : 'text-[#86868B] dark:text-[#8E8E93]'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5">
              {/* Compact Folder Filter */}
              <div className="flex items-center gap-1">
                <label htmlFor="toolbar-folder-filter" className="sr-only">
                  Filter by folder
                </label>
                <select
                  id="toolbar-folder-filter"
                  value={activeFolderId ?? ''}
                  onChange={(e) => setActiveFolderId(e.target.value || null)}
                  className="qs-glass-card min-h-[34px] rounded-[11px] border border-black/[0.06] dark:border-white/[0.1] px-2.5 py-1 text-xs font-medium text-[#1D1D1F] dark:text-[#F5F5F7] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35 cursor-pointer"
                >
                  <option value="" className="bg-white dark:bg-[#1C1C1E]">All folders</option>
                  {activeFolders.map((f) => (
                    <option key={f.id} value={f.id} className="bg-white dark:bg-[#1C1C1E]">
                      {f.name}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setCreatingFolder((v) => !v)}
                  aria-label="New folder"
                  title="New folder"
                  className="qs-glass-card min-h-[34px] min-w-[34px] flex items-center justify-center rounded-[11px] border border-black/[0.06] dark:border-white/[0.1] text-[#6E6E73] dark:text-[#98989D] hover:text-[#007AFF] dark:hover:text-[#0A84FF] cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Instant Search */}
              <div className="relative flex-1 sm:w-48">
                <Search
                  className="w-3.5 h-3.5 text-[#86868B] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
                <label htmlFor="library-search-input" className="sr-only">
                  Search saved items
                </label>
                <input
                  id="library-search-input"
                  ref={searchInputRef}
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search... (/)"
                  className="qs-glass-card w-full min-h-[34px] rounded-[11px] border border-black/[0.06] dark:border-white/[0.1] pl-8 pr-2.5 py-1 text-xs text-[#1D1D1F] dark:text-[#F5F5F7] placeholder:text-[#86868B] focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35"
                />
              </div>

              {/* List / Grid Switch */}
              <div
                role="group"
                aria-label="View layout"
                className="hidden sm:flex items-center p-[3px] rounded-[11px] bg-black/[0.05] dark:bg-white/[0.08]"
              >
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  className={`p-1.5 rounded-[8px] transition-colors duration-150 cursor-pointer ${
                    viewMode === 'list'
                      ? 'bg-white dark:bg-[#2C2C2E] text-[#007AFF] dark:text-[#0A84FF] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  <List className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  className={`p-1.5 rounded-[8px] transition-colors duration-150 cursor-pointer ${
                    viewMode === 'grid'
                      ? 'bg-white dark:bg-[#2C2C2E] text-[#007AFF] dark:text-[#0A84FF] shadow-sm'
                      : 'text-[#6E6E73] dark:text-[#98989D] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* Inline New Folder Bar */}
          {creatingFolder && (
            <form onSubmit={handleCreateFolder} className="flex items-center gap-2 max-w-sm">
              <label htmlFor="new-folder-name" className="sr-only">
                Folder name
              </label>
              <input
                id="new-folder-name"
                type="text"
                autoFocus
                value={newFolderName}
                onChange={(e) => setNewFolderName(e.target.value)}
                placeholder="New folder name..."
                className="qs-glass-card flex-1 rounded-[11px] border border-black/[0.08] dark:border-white/[0.12] px-3 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-[#007AFF]/35"
              />
              <button
                type="submit"
                className="px-3 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-xs font-semibold text-white cursor-pointer"
              >
                Create
              </button>
              <button
                type="button"
                onClick={() => setCreatingFolder(false)}
                className="px-2 py-1.5 rounded-[11px] text-xs text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] cursor-pointer"
              >
                Cancel
              </button>
            </form>
          )}

          {/* Active Folder / Tag Banner */}
          {(activeTag || (activeFolderId && folderMap.get(activeFolderId))) && (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
              <div className="flex items-center gap-2">
                {activeFolderId && folderMap.get(activeFolderId) && (
                  <span>
                    Folder: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">{folderMap.get(activeFolderId)!.name}</strong>
                  </span>
                )}
                {activeTag && (
                  <span>
                    Tag: <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">#{activeTag}</strong>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setActiveFolderId(null);
                    setActiveTag(null);
                  }}
                  className="text-[#007AFF] dark:text-[#0A84FF] hover:underline cursor-pointer"
                >
                  Clear
                </button>
              </div>

              {activeFolderId && folderMap.get(activeFolderId) && (
                <button
                  type="button"
                  onClick={() => {
                    const f = folderMap.get(activeFolderId)!;
                    setShareTarget({ type: 'folder', id: f.id, title: f.name });
                  }}
                  className="inline-flex items-center gap-1 text-[#1D1D1F] dark:text-[#F5F5F7] hover:text-[#007AFF] dark:hover:text-[#0A84FF] font-medium cursor-pointer"
                >
                  <Share2 className="w-3.5 h-3.5" />
                  Share folder
                </button>
              )}
            </div>
          )}

          {/* Saved Items Feed */}
          {loading ? (
            <div className="space-y-2">
              {[1, 2].map((n) => (
                <div
                  key={n}
                  className="qs-glass-card h-16 rounded-[18px] border border-black/[0.06] dark:border-white/[0.09] opacity-75"
                />
              ))}
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="qs-glass-card rounded-[20px] border border-black/[0.06] dark:border-white/[0.09] p-8 text-center space-y-3">
              <div className="flex justify-center">
                <BrandLogo size="lg" />
              </div>
              <div className="space-y-1">
                <h2 className="font-display text-[15px] font-semibold tracking-[-0.01em] text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {searchQuery || activeTag || activeFolderId || navFilter !== 'all'
                    ? 'No matching items'
                    : 'Your library is empty'}
                </h2>
                <p className="text-xs text-[#6E6E73] dark:text-[#98989D] max-w-sm mx-auto leading-relaxed">
                  {searchQuery || activeTag || activeFolderId || navFilter !== 'all'
                    ? 'No saved links or text match your current filter.'
                    : 'Paste any URL or type text above — links appear in All & Links, text appears in All & Text.'}
                </p>
              </div>
              {(searchQuery || activeTag || activeFolderId || navFilter !== 'all') && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchQuery('');
                    setActiveTag(null);
                    setActiveFolderId(null);
                    setNavFilter('all');
                  }}
                  className="px-4 py-1.5 rounded-[11px] bg-[#007AFF] hover:bg-[#0066D6] dark:bg-[#0A84FF] text-white text-xs font-semibold cursor-pointer"
                >
                  Show All
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-3.5">
              {pinnedVisible.length > 0 && (
                <section aria-label="Pinned items" className="space-y-2">
                  <h2 className="text-[11.5px] font-semibold text-[#6E6E73] dark:text-[#98989D] px-1">
                    Pinned
                  </h2>
                  <div
                    className={
                      viewMode === 'grid'
                        ? 'grid grid-cols-1 md:grid-cols-2 gap-2.5'
                        : 'flex flex-col gap-2'
                    }
                  >
                    {pinnedVisible.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        folder={item.folderId ? folderMap.get(item.folderId) : undefined}
                        viewMode={viewMode}
                        onOpen={handleOpenItem}
                        onTogglePin={handleTogglePin}
                        onDelete={handleDeleteCard}
                        onShare={handleShareItem}
                        onTagClick={handleTagClick}
                      />
                    ))}
                  </div>
                </section>
              )}

              {regularVisible.length > 0 && (
                <section aria-label="Saved items" className="space-y-2">
                  {pinnedVisible.length > 0 && (
                    <h2 className="text-[11.5px] font-semibold text-[#6E6E73] dark:text-[#98989D] px-1">
                      Saved
                    </h2>
                  )}
                  <div
                    className={
                      viewMode === 'grid'
                        ? 'grid grid-cols-1 md:grid-cols-2 gap-2.5'
                        : 'flex flex-col gap-2'
                    }
                  >
                    {regularVisible.map((item) => (
                      <ItemCard
                        key={item.id}
                        item={item}
                        folder={item.folderId ? folderMap.get(item.folderId) : undefined}
                        viewMode={viewMode}
                        onOpen={handleOpenItem}
                        onTogglePin={handleTogglePin}
                        onDelete={handleDeleteCard}
                        onShare={handleShareItem}
                        onTagClick={handleTagClick}
                      />
                    ))}
                  </div>
                </section>
              )}
            </div>
          )}
        </main>

        {/* Progressive-Disclosure Apple Dock Footer */}
        <footer className="sticky bottom-2.5 z-20 w-full max-w-4xl mx-auto px-3 sm:px-5 pb-1 mt-auto pointer-events-none">
          <div className="pointer-events-auto qs-glass-chrome rounded-[18px] border border-black/[0.07] dark:border-white/[0.11] overflow-hidden">
            {/* Progressive Disclosure Dock Tray (Mobile expand) */}
            <AnimatePresence>
              {dockExpanded && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                  className="sm:hidden border-b border-black/[0.06] dark:border-white/[0.09] px-3.5 py-2.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-[#3A3A3C] dark:text-[#D1D1D6]"
                >
                  <button
                    type="button"
                    onClick={() => {
                      setDockExpanded(false);
                      setAccessModalTab('extensions');
                    }}
                    className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] font-medium cursor-pointer"
                  >
                    Extension & Mobile
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDockExpanded(false);
                      setAccessModalTab('email');
                    }}
                    className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] font-medium cursor-pointer"
                  >
                    Email-to-Save
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDockExpanded(false);
                      setAccessModalTab('importExport');
                    }}
                    className="hover:text-[#007AFF] dark:hover:text-[#0A84FF] font-medium cursor-pointer"
                  >
                    Import / Export
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDockExpanded(false);
                      setShowWipeDialog(true);
                    }}
                    className="inline-flex items-center gap-1 text-[#FF3B30] dark:text-[#FF453A] font-medium cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" aria-hidden="true" />
                    Clear All Data & Existence
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Base Compact Dock Row */}
            <div className="px-3.5 h-11 flex items-center justify-between gap-2 text-[11.5px] text-[#6E6E73] dark:text-[#98989D]">
              <div className="flex items-center gap-2 min-w-0 tabular-nums">
                <span className="truncate font-medium text-[#3A3A3C] dark:text-[#D1D1D6]">
                  {user
                    ? user.provider === 'supabase'
                      ? 'Synced with Supabase'
                      : 'Cloud synced'
                    : isSupabaseConfigured
                      ? 'Supabase ready'
                      : 'Saved locally'}
                </span>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <button
                  type="button"
                  onClick={() => setAccessModalTab('extensions')}
                  className="hidden sm:inline hover:text-[#007AFF] dark:hover:text-[#0A84FF] whitespace-nowrap cursor-pointer"
                >
                  Extension & Mobile
                </button>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <button
                  type="button"
                  onClick={() => setAccessModalTab('email')}
                  className="hidden sm:inline hover:text-[#007AFF] dark:hover:text-[#0A84FF] whitespace-nowrap cursor-pointer"
                >
                  Email-to-Save
                </button>
                <span aria-hidden="true" className="hidden sm:inline">·</span>
                <button
                  type="button"
                  onClick={() => setAccessModalTab('importExport')}
                  className="hidden sm:inline hover:text-[#007AFF] dark:hover:text-[#0A84FF] whitespace-nowrap cursor-pointer"
                >
                  Import / Export
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setShowWipeDialog(true)}
                  className="hidden sm:inline-flex items-center gap-1 text-[#FF3B30] dark:text-[#FF453A] hover:underline font-medium whitespace-nowrap cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" aria-hidden="true" />
                  Clear All Data & Existence
                </button>

                <button
                  type="button"
                  onClick={() => setDockExpanded((v) => !v)}
                  aria-expanded={dockExpanded}
                  className="sm:hidden inline-flex items-center gap-1 px-2.5 py-1 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.09] text-[#1D1D1F] dark:text-[#F5F5F7] text-xs font-medium cursor-pointer"
                >
                  <span>Tools</span>
                  <ChevronUp
                    className={`w-3.5 h-3.5 transition-transform ${dockExpanded ? 'rotate-180' : ''}`}
                    aria-hidden="true"
                  />
                </button>
              </div>
            </div>
          </div>
        </footer>

        {/* Native Spring Sheets */}
        <AnimatePresence>
          {editingItem && (
            <ItemDetailModal
              key="detail-sheet"
              item={editingItem}
              folders={folders}
              onClose={() => setEditingItem(null)}
              onUpdate={handleUpdateItem}
              onDelete={handleDeleteItem}
              onShare={(it) => {
                setEditingItem(null);
                setShareTarget({ type: 'item', id: it.id, title: it.title });
              }}
            />
          )}

          {shareTarget && (
            <ShareModal
              key="share-sheet"
              targetType={shareTarget.type}
              targetId={shareTarget.id}
              targetTitle={shareTarget.title}
              user={user}
              existingShares={shares}
              onClose={() => setShareTarget(null)}
              onShareCreated={(share) => setShares((prev) => [share, ...prev])}
              onShareRevoked={(shareId) =>
                setShares((prev) =>
                  prev.map((s) => (s.id === shareId ? { ...s, isRevoked: true } : s)),
                )
              }
              onOpenAuth={() => setAccessModalTab('account')}
            />
          )}

          {accessModalTab && (
            <UniversalAccessModal
              key="access-sheet"
              initialTab={accessModalTab}
              user={user}
              extensionToken={extensionToken}
              items={items}
              folders={folders}
              emailLogs={emailLogs}
              pendingCount={counts.pending}
              lastSyncedAt={lastSyncedAt}
              onClose={() => setAccessModalTab(null)}
              onAuthSuccess={async (loggedUser, token) => {
                setUser(loggedUser);
                if (token) setExtensionToken(token);
                await flushPendingSyncQueue(loggedUser);
                const localUnsynced = activeItems.map((i) => ({ ...i, userId: loggedUser.id }));
                const localFoldersToPush = activeFolders.map((f) => ({ ...f, userId: loggedUser.id }));
                if (localUnsynced.length > 0 || localFoldersToPush.length > 0) {
                  await pushChangesToCloud(loggedUser, localUnsynced, localFoldersToPush);
                }
                await syncWithCloud(loggedUser);
              }}
              onLogout={async () => {
                await signOutCloud(user);
                setUser(null);
                setExtensionToken(null);
                setShares([]);
                setEmailLogs([]);
              }}
              onSyncNow={() => syncWithCloud(user)}
              onRotateEmailAlias={async () => {
                if (!user) return;
                const nextAlias = await rotateEmailAliasCloud(user);
                if (nextAlias) {
                  setUser((u) => (u ? { ...u, emailAlias: nextAlias } : null));
                }
              }}
              onEmailCaptured={async (newItem) => {
                await idbPutItems([newItem]);
                setItems((prev) => [newItem, ...prev.filter((i) => i.id !== newItem.id)]);
                await syncWithCloud(user);
              }}
              onBulkImport={handleBulkImport}
              onRequestWipe={() => {
                setAccessModalTab(null);
                setShowWipeDialog(true);
              }}
            />
          )}

          {showWipeDialog && (
            <WipeConfirmDialog
              key="wipe-sheet"
              hasCloudAccount={Boolean(user)}
              onClose={() => setShowWipeDialog(false)}
              onConfirmWipe={handleWipeAll}
            />
          )}
        </AnimatePresence>
      </div>
    </MotionConfig>
  );
}
