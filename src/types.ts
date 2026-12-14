export type ItemType = 'link' | 'note';

export type ItemSource = 'web' | 'paste' | 'extension' | 'email' | 'share' | 'import';

export type SyncStatus = 'synced' | 'pending';

export type ViewMode = 'list' | 'grid';

export type NavFilter =
  | 'all'
  | 'links'
  | 'notes'
  | 'pinned'
  | 'archived';

export interface SavedItem {
  id: string;
  userId: string;
  title: string;
  content: string;
  url: string | null;
  domain: string | null;
  type: ItemType;
  language: string | null;
  tags: string[];
  folderId: string | null;
  isPinned: boolean;
  isFavorite: boolean;
  isArchived: boolean;
  contentHash: string;
  source: ItemSource;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  syncStatus: SyncStatus;
}

export interface Folder {
  id: string;
  userId: string;
  name: string;
  color: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface ShareLink {
  id: string;
  slug: string;
  targetType: 'item' | 'folder';
  targetId: string;
  title: string;
  hasPassword: boolean;
  expiresAt: string | null;
  isRevoked: boolean;
  viewCount: number;
  createdAt: string;
}

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  emailAlias: string;
  provider: 'cloud-sqlite' | 'supabase';
  createdAt: string;
}

export interface SyncQueueEntry {
  id: string;
  entity: 'item' | 'folder';
  action: 'upsert' | 'delete';
  entityId: string;
  payload: unknown;
  createdAt: string;
}

export interface AppSettings {
  theme: 'light' | 'dark';
  viewMode: ViewMode;
  autoSaveClipboard: boolean;
  lastSyncedAt: string | null;
}

export type ExportFormat = 'json' | 'txt' | 'csv' | 'markdown' | 'html';

export interface ParsedImportResult {
  folders: Array<{ name: string; color?: string }>;
  items: Array<{
    title: string;
    content: string;
    url?: string | null;
    type?: ItemType;
    tags?: string[];
    folderName?: string | null;
    isPinned?: boolean;
    isFavorite?: boolean;
    createdAt?: string;
  }>;
}
