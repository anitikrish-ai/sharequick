import type { Folder, SavedItem, ShareLink, UserAccount } from '../types.ts';
import { detectContent } from './detection.ts';
import {
  idbClearSyncQueue,
  idbDeleteFolder,
  idbDeleteItem,
  idbEnqueueSync,
  idbGetAllFolders,
  idbGetAllItems,
  idbGetSyncQueue,
  idbPutFolder,
  idbPutFolders,
  idbPutItem,
  idbPutItems,
  idbWipeAllStores,
} from './idb.ts';
import { getSupabaseClient, invokePublicSupabaseRpc, isSupabaseConfigured } from './supabase.ts';

export interface EmailLog {
  id: string;
  fromEmail: string;
  subject: string;
  itemId: string | null;
  receivedAt: string;
}

const UNTOUCHED_STARTER_ITEMS: Record<string, string> = {
  'seed-react-docs': '2026-12-13T09:15:00.000Z',
  'seed-welcome-note': '2026-12-14T04:00:00.000Z',
  'seed-ts-snippet': '2026-12-14T04:00:00.000Z',
};

const UNTOUCHED_STARTER_FOLDERS: Record<string, string> = {
  'folder-reading': '2026-12-12T08:05:00.000Z',
  'folder-notes': '2026-12-12T08:10:00.000Z',
  'folder-snippets': '2026-12-12T08:15:00.000Z',
};

function normalizeItemType(raw: unknown): 'link' | 'note' {
  return raw === 'link' ? 'link' : 'note';
}

export async function ensureSeededLocalData(): Promise<{ items: SavedItem[]; folders: Folder[] }> {
  const [existingItems, existingFolders] = await Promise.all([
    idbGetAllItems(),
    idbGetAllFolders(),
  ]);

  // Clean out any untouched legacy starter seeds without ever removing user data
  const cleanedItems: SavedItem[] = [];
  for (const item of existingItems) {
    if (UNTOUCHED_STARTER_ITEMS[item.id] === item.updatedAt) {
      await idbDeleteItem(item.id);
    } else {
      cleanedItems.push({
        ...item,
        type: normalizeItemType(item.type),
        language: null,
      });
    }
  }

  const cleanedFolders: Folder[] = [];
  for (const folder of existingFolders) {
    if (UNTOUCHED_STARTER_FOLDERS[folder.id] === folder.updatedAt) {
      await idbDeleteFolder(folder.id);
    } else {
      cleanedFolders.push(folder);
    }
  }

  return { items: cleanedItems, folders: cleanedFolders };
}

export async function fetchCurrentAccount(): Promise<{
  user: UserAccount | null;
  extensionToken?: string;
}> {
  if (isSupabaseConfigured) {
    const supabase = getSupabaseClient()!;
    const { data: sessionData } = await supabase.auth.getSession();
    const authUser = sessionData.session?.user;
    if (!authUser) return { user: null };

    const { data: profile } = await supabase
      .from('profiles')
      .select('email, display_name, email_alias, created_at')
      .eq('id', authUser.id)
      .maybeSingle();

    return {
      user: {
        id: authUser.id,
        email: profile?.email ?? authUser.email ?? '',
        displayName:
          profile?.display_name ||
          (authUser.user_metadata?.display_name as string | undefined) ||
          authUser.email?.split('@')[0] ||
          'User',
        emailAlias: profile?.email_alias ?? `save+${authUser.id.slice(0, 8)}@save.quicksave.app`,
        provider: 'supabase',
        createdAt: profile?.created_at ?? authUser.created_at,
      },
      extensionToken: sessionData.session?.access_token,
    };
  }

  const res = await fetch('/api/auth/me', { credentials: 'include' });
  if (!res.ok) return { user: null };
  return res.json();
}

export async function pullRemoteLibrary(user: UserAccount): Promise<{
  items: SavedItem[];
  folders: Folder[];
  shares: ShareLink[];
  emailLogs: EmailLog[];
}> {
  if (isSupabaseConfigured && user.provider === 'supabase') {
    const supabase = getSupabaseClient()!;
    const [itemsRes, foldersRes, sharesRes, emailRes] = await Promise.all([
      supabase.from('saved_items').select('*').order('updated_at', { ascending: false }),
      supabase.from('folders').select('*').order('created_at', { ascending: true }),
      supabase.from('share_links').select('*').order('created_at', { ascending: false }),
      supabase.from('email_logs').select('*').order('received_at', { ascending: false }).limit(20),
    ]);

    if (itemsRes.error) throw new Error(itemsRes.error.message);
    if (foldersRes.error) throw new Error(foldersRes.error.message);

    const items: SavedItem[] = (itemsRes.data ?? []).map((r) => ({
      id: r.id,
      userId: r.user_id,
      title: r.title,
      content: r.content,
      url: r.url,
      domain: r.domain,
      type: normalizeItemType(r.type),
      language: null,
      tags: r.tags ?? [],
      folderId: r.folder_id,
      isPinned: Boolean(r.is_pinned),
      isFavorite: Boolean(r.is_favorite),
      isArchived: Boolean(r.is_archived),
      contentHash: r.content_hash,
      source: r.source,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
      deletedAt: r.deleted_at,
      syncStatus: 'synced',
    }));

    const folders: Folder[] = (foldersRes.data ?? []).map((f) => ({
      id: f.id,
      userId: f.user_id,
      name: f.name,
      color: f.color,
      createdAt: f.created_at,
      updatedAt: f.updated_at,
      deletedAt: f.deleted_at,
    }));

    const shares: ShareLink[] = (sharesRes.data ?? []).map((s) => ({
      id: s.id,
      slug: s.slug,
      targetType: s.target_type,
      targetId: s.target_id,
      title: s.title,
      hasPassword: Boolean(s.password_hash),
      expiresAt: s.expires_at,
      isRevoked: Boolean(s.is_revoked),
      viewCount: s.view_count ?? 0,
      createdAt: s.created_at,
    }));

    const emailLogs: EmailLog[] = (emailRes.data ?? []).map((e) => ({
      id: e.id,
      fromEmail: e.from_email,
      subject: e.subject,
      itemId: e.item_id,
      receivedAt: e.received_at,
    }));

    return { items, folders, shares, emailLogs };
  }

  const res = await fetch('/api/library', { credentials: 'include' });
  if (!res.ok) {
    throw new Error('Failed to sync cloud library');
  }
  return res.json();
}

export async function pushChangesToCloud(
  user: UserAccount | null,
  itemsToPush: SavedItem[],
  foldersToPush: Folder[],
): Promise<boolean> {
  if (!user) return false;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return false;
  }

  try {
    if (isSupabaseConfigured && user.provider === 'supabase') {
      const supabase = getSupabaseClient()!;
      if (foldersToPush.length > 0) {
        const { error: folderErr } = await supabase.from('folders').upsert(
          foldersToPush.map((f) => ({
            id: f.id,
            user_id: user.id,
            name: f.name,
            color: f.color,
            created_at: f.createdAt,
            updated_at: f.updatedAt,
            deleted_at: f.deletedAt,
          })),
        );
        if (folderErr) return false;
      }
      if (itemsToPush.length > 0) {
        const { error: itemErr } = await supabase.from('saved_items').upsert(
          itemsToPush.map((i) => ({
            id: i.id,
            user_id: user.id,
            title: i.title,
            content: i.content,
            url: i.url,
            domain: i.domain,
            type: normalizeItemType(i.type),
            language: null,
            tags: i.tags,
            folder_id: i.folderId,
            is_pinned: i.isPinned,
            is_favorite: i.isFavorite,
            is_archived: i.isArchived,
            content_hash: i.contentHash,
            source: i.source,
            created_at: i.createdAt,
            updated_at: i.updatedAt,
            deleted_at: i.deletedAt,
          })),
        );
        if (itemErr) return false;
      }
      return true;
    }

    const res = await fetch('/api/sync/push', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ items: itemsToPush, folders: foldersToPush }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function saveItemLocalAndSync(
  item: SavedItem,
  user: UserAccount | null,
): Promise<SavedItem> {
  const optimistic: SavedItem = {
    ...item,
    type: normalizeItemType(item.type),
    language: null,
    userId: user?.id ?? item.userId,
    syncStatus: user ? 'pending' : 'synced',
  };
  await idbPutItem(optimistic);

  if (user) {
    const ok = await pushChangesToCloud(user, [optimistic], []);
    if (ok) {
      const syncedItem: SavedItem = { ...optimistic, syncStatus: 'synced' };
      await idbPutItem(syncedItem);
      return syncedItem;
    }
    await idbEnqueueSync({
      id: `${Date.now()}-${item.id}`,
      entity: 'item',
      action: item.deletedAt ? 'delete' : 'upsert',
      entityId: item.id,
      payload: optimistic,
      createdAt: new Date().toISOString(),
    });
  }
  return optimistic;
}

export async function saveFolderLocalAndSync(
  folder: Folder,
  user: UserAccount | null,
): Promise<Folder> {
  const optimistic: Folder = { ...folder, userId: user?.id ?? folder.userId };
  await idbPutFolder(optimistic);

  if (user) {
    const ok = await pushChangesToCloud(user, [], [optimistic]);
    if (!ok) {
      await idbEnqueueSync({
        id: `${Date.now()}-${folder.id}`,
        entity: 'folder',
        action: folder.deletedAt ? 'delete' : 'upsert',
        entityId: folder.id,
        payload: optimistic,
        createdAt: new Date().toISOString(),
      });
    }
  }
  return optimistic;
}

export async function flushPendingSyncQueue(user: UserAccount | null): Promise<number> {
  if (!user) return 0;
  if (typeof navigator !== 'undefined' && !navigator.onLine) return 0;

  const queue = await idbGetSyncQueue();
  if (queue.length === 0) return 0;

  const items: SavedItem[] = [];
  const folders: Folder[] = [];
  for (const entry of queue) {
    if (entry.entity === 'item') items.push(entry.payload as SavedItem);
    if (entry.entity === 'folder') folders.push(entry.payload as Folder);
  }

  const ok = await pushChangesToCloud(user, items, folders);
  if (!ok) return 0;

  await idbClearSyncQueue();
  if (items.length > 0) {
    await idbPutItems(items.map((i) => ({ ...i, syncStatus: 'synced' as const })));
  }
  return queue.length;
}

export function mergeLibrariesLWW(localItems: SavedItem[], remoteItems: SavedItem[]): SavedItem[] {
  const map = new Map<string, SavedItem>();
  for (const item of localItems) {
    map.set(item.id, { ...item, type: normalizeItemType(item.type), language: null });
  }
  for (const remote of remoteItems) {
    const local = map.get(remote.id);
    if (!local || remote.updatedAt >= local.updatedAt) {
      map.set(remote.id, {
        ...remote,
        type: normalizeItemType(remote.type),
        language: null,
        syncStatus: 'synced',
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export function mergeFoldersLWW(localFolders: Folder[], remoteFolders: Folder[]): Folder[] {
  const map = new Map<string, Folder>();
  for (const folder of localFolders) {
    map.set(folder.id, folder);
  }
  for (const remote of remoteFolders) {
    const local = map.get(remote.id);
    if (!local || remote.updatedAt >= local.updatedAt) {
      map.set(remote.id, remote);
    }
  }
  return Array.from(map.values()).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function signUpOrSignInCloud(params: {
  mode: 'login' | 'register';
  email: string;
  password: string;
  displayName?: string;
}): Promise<{ user: UserAccount; token?: string }> {
  if (isSupabaseConfigured) {
    const supabase = getSupabaseClient()!;
    if (params.mode === 'register') {
      const { data, error } = await supabase.auth.signUp({
        email: params.email.trim(),
        password: params.password,
        options: {
          emailRedirectTo: typeof window !== 'undefined' ? window.location.origin : undefined,
          data: { display_name: params.displayName?.trim() || params.email.split('@')[0] },
        },
      });
      if (error) throw new Error(error.message);
      if (!data.user) throw new Error('Check your email to confirm your Supabase account.');
      if (!data.session) {
        throw new Error('Account created — check your email to confirm, then sign in.');
      }
      if (params.displayName?.trim()) {
        await supabase
          .from('profiles')
          .update({ display_name: params.displayName.trim() })
          .eq('id', data.user.id);
      }
      const { user } = await fetchCurrentAccount();
      if (!user) throw new Error('Account created — please verify your email and sign in.');
      return { user, token: data.session.access_token };
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({
        email: params.email.trim(),
        password: params.password,
      });
      if (error) throw new Error(error.message);
      const { user } = await fetchCurrentAccount();
      if (!user) throw new Error('Unable to load user profile');
      return { user, token: data.session?.access_token };
    }
  }

  const endpoint = params.mode === 'register' ? '/api/auth/register' : '/api/auth/login';
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      email: params.email,
      password: params.password,
      displayName: params.displayName,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Authentication failed');
  return { user: data.user, token: data.token };
}

export async function signOutCloud(user: UserAccount | null): Promise<void> {
  if (isSupabaseConfigured && user?.provider === 'supabase') {
    const supabase = getSupabaseClient();
    await supabase?.auth.signOut();
    return;
  }
  await fetch('/api/auth/logout', { method: 'POST', credentials: 'include' }).catch(() => {});
}

export async function createShareLinkCloud(
  user: UserAccount,
  params: {
    targetType: 'item' | 'folder';
    targetId: string;
    title: string;
    password?: string;
    expiresAt: string | null;
  },
): Promise<ShareLink> {
  if (isSupabaseConfigured && user.provider === 'supabase') {
    const supabase = getSupabaseClient()!;
    const { data, error } = await supabase.rpc('create_my_share_link', {
      p_target_type: params.targetType,
      p_target_id: params.targetId,
      p_title: params.title,
      p_password: params.password ?? null,
      p_expires_at: params.expiresAt,
    });
    if (error) throw new Error(error.message);
    return data as ShareLink;
  }

  const res = await fetch('/api/shares', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify(params),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Could not create share link');
  return data.share;
}

export async function revokeShareLinkCloud(user: UserAccount, shareId: string): Promise<boolean> {
  if (isSupabaseConfigured && user.provider === 'supabase') {
    const supabase = getSupabaseClient()!;
    const { error } = await supabase
      .from('share_links')
      .update({ is_revoked: true })
      .eq('id', shareId)
      .eq('user_id', user.id);
    return !error;
  }

  const res = await fetch(`/api/shares/${encodeURIComponent(shareId)}/revoke`, {
    method: 'POST',
    credentials: 'include',
  });
  return res.ok;
}

export async function fetchPublicShareCloud(
  slug: string,
  password?: string,
): Promise<{
  requiresPassword: boolean;
  share?: ShareLink;
  folder?: Folder | null;
  items?: SavedItem[];
}> {
  if (!slug.trim()) {
    throw new Error('Invalid or missing shared link.');
  }

  if (isSupabaseConfigured) {
    const supabase = getSupabaseClient()!;
    const rpcParams = {
      p_slug: slug,
      p_password: password ?? null,
    };
    let data: unknown = null;
    const { data: rpcData, error } = await supabase.rpc('get_public_share', rpcParams);

    if (error) {
      const msg = error.message || '';
      if (/jwt|token|auth|expired|unauthorized/i.test(msg)) {
        data = await invokePublicSupabaseRpc('get_public_share', rpcParams);
      } else {
        throw new Error(msg);
      }
    } else {
      data = rpcData;
    }

    if (!data || typeof data !== 'object') {
      throw new Error('Shared link not found.');
    }

    const payload = data as {
      error?: string;
      requiresPassword?: boolean;
      share?: ShareLink;
      folder?: Folder | null;
      items?: SavedItem[];
    };
    if (payload.error) throw new Error(payload.error);
    return {
      requiresPassword: Boolean(payload.requiresPassword),
      share: payload.share,
      folder: payload.folder ?? null,
      items: Array.isArray(payload.items) ? payload.items : [],
    };
  }

  const endpoint = password
    ? `/api/public/shares/${encodeURIComponent(slug)}/unlock`
    : `/api/public/shares/${encodeURIComponent(slug)}`;
  const res = await fetch(
    endpoint,
    password
      ? {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password }),
        }
      : undefined,
  );
  const text = await res.text();
  let json: Record<string, unknown> | null = null;
  if (text) {
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      throw new Error('Share link unavailable.');
    }
  }
  if (!res.ok || !json) {
    throw new Error((json?.error as string | undefined) || 'Share link unavailable');
  }
  return json as unknown as {
    requiresPassword: boolean;
    share?: ShareLink;
    folder?: Folder | null;
    items?: SavedItem[];
  };
}

export async function rotateEmailAliasCloud(user: UserAccount): Promise<string | null> {
  if (isSupabaseConfigured && user.provider === 'supabase') {
    const supabase = getSupabaseClient()!;
    const { data, error } = await supabase.rpc('rotate_my_email_alias');
    if (error) throw new Error(error.message);
    return String(data);
  }

  const res = await fetch('/api/account/rotate-email-alias', {
    method: 'POST',
    credentials: 'include',
  });
  if (!res.ok) return null;
  const data = await res.json();
  return data.emailAlias ?? null;
}

export async function deliverEmailToInboxCloud(
  user: UserAccount,
  params: { from: string; subject: string; text: string },
): Promise<SavedItem> {
  if (isSupabaseConfigured && user.provider === 'supabase') {
    const supabase = getSupabaseClient()!;
    const detected = detectContent(params.text, params.subject || undefined);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const tags = Array.from(new Set([...detected.tags, 'email']));

    const { error: itemErr } = await supabase.from('saved_items').insert({
      id,
      user_id: user.id,
      title: detected.title,
      content: detected.content,
      url: detected.url,
      domain: detected.domain,
      type: detected.type,
      language: null,
      tags,
      folder_id: null,
      is_pinned: false,
      is_favorite: false,
      is_archived: false,
      content_hash: detected.contentHash,
      source: 'email',
      created_at: now,
      updated_at: now,
      deleted_at: null,
    });
    if (itemErr) throw new Error(itemErr.message);

    await supabase.from('email_logs').insert({
      id: crypto.randomUUID(),
      user_id: user.id,
      from_email: params.from,
      subject: params.subject || detected.title,
      item_id: id,
      received_at: now,
    });

    return {
      id,
      userId: user.id,
      title: detected.title,
      content: detected.content,
      url: detected.url,
      domain: detected.domain,
      type: detected.type,
      language: null,
      tags,
      folderId: null,
      isPinned: false,
      isFavorite: false,
      isArchived: false,
      contentHash: detected.contentHash,
      source: 'email',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
      syncStatus: 'synced',
    };
  }

  const res = await fetch('/api/email/inbound', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'include',
    body: JSON.stringify({
      to: user.emailAlias,
      from: params.from,
      subject: params.subject,
      text: params.text,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Failed to save email');
  return data.item;
}

export function subscribeSupabaseRealtime(
  user: UserAccount | null,
  onSyncEvent: () => void,
): () => void {
  if (!isSupabaseConfigured || !user || user.provider !== 'supabase') {
    return () => {};
  }
  const supabase = getSupabaseClient();
  if (!supabase) return () => {};
  const channel = supabase
    .channel(`quicksave:${user.id}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'saved_items', filter: `user_id=eq.${user.id}` },
      onSyncEvent,
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'folders', filter: `user_id=eq.${user.id}` },
      onSyncEvent,
    )
    .subscribe();

  return () => {
    void supabase.removeChannel(channel);
  };
}

export async function wipeWholeExistence(
  user: UserAccount | null,
  confirmationPhrase: string,
): Promise<void> {
  if (confirmationPhrase.trim() !== 'DELETE EVERYTHING') {
    throw new Error('Please type DELETE EVERYTHING to confirm.');
  }

  if (user) {
    if (isSupabaseConfigured && user.provider === 'supabase') {
      const supabase = getSupabaseClient()!;
      const { error } = await supabase.rpc('wipe_my_quicksave_data');
      if (error) throw new Error(error.message);
      await supabase.auth.signOut();
    } else {
      const res = await fetch('/api/account/wipe', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ confirmation: confirmationPhrase.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to erase cloud account data.');
      }
    }
  }

  await idbWipeAllStores(true);
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem('quicksave-theme');
    window.localStorage.removeItem('quicksave-view');
    if ('caches' in window) {
      const keys = await window.caches.keys();
      await Promise.all(keys.map((k) => window.caches.delete(k)));
    }
  }
}
