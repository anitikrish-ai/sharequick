import type { AppSettings, Folder, SavedItem, SyncQueueEntry } from '../types.ts';

const DB_NAME = 'quicksave-db';
const DB_VERSION = 1;

const STORE_ITEMS = 'items';
const STORE_FOLDERS = 'folders';
const STORE_SYNC_QUEUE = 'syncQueue';
const STORE_META = 'meta';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;

  dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);

    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_ITEMS)) {
        const itemsStore = db.createObjectStore(STORE_ITEMS, { keyPath: 'id' });
        itemsStore.createIndex('updatedAt', 'updatedAt');
        itemsStore.createIndex('contentHash', 'contentHash');
      }
      if (!db.objectStoreNames.contains(STORE_FOLDERS)) {
        db.createObjectStore(STORE_FOLDERS, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_SYNC_QUEUE)) {
        db.createObjectStore(STORE_SYNC_QUEUE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'key' });
      }
    };

    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('Failed to open IndexedDB'));
    };
  });

  return dbPromise;
}

function txPromise<T>(
  storeName: string,
  mode: IDBTransactionMode,
  fn: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const req = fn(store);
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
      }),
  );
}

export async function idbGetAllItems(): Promise<SavedItem[]> {
  const all = await txPromise<SavedItem[]>(STORE_ITEMS, 'readonly', (s) => s.getAll());
  return all.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function idbPutItem(item: SavedItem): Promise<void> {
  await txPromise(STORE_ITEMS, 'readwrite', (s) => s.put(item));
}

export async function idbPutItems(items: SavedItem[]): Promise<void> {
  if (items.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ITEMS, 'readwrite');
    const store = tx.objectStore(STORE_ITEMS);
    for (const item of items) {
      store.put(item);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB bulk put failed'));
  });
}

export async function idbDeleteItem(id: string): Promise<void> {
  await txPromise(STORE_ITEMS, 'readwrite', (s) => s.delete(id));
}

export async function idbGetAllFolders(): Promise<Folder[]> {
  const all = await txPromise<Folder[]>(STORE_FOLDERS, 'readonly', (s) => s.getAll());
  return all.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function idbPutFolder(folder: Folder): Promise<void> {
  await txPromise(STORE_FOLDERS, 'readwrite', (s) => s.put(folder));
}

export async function idbDeleteFolder(id: string): Promise<void> {
  await txPromise(STORE_FOLDERS, 'readwrite', (s) => s.delete(id));
}

export async function idbPutFolders(folders: Folder[]): Promise<void> {
  if (folders.length === 0) return;
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_FOLDERS, 'readwrite');
    const store = tx.objectStore(STORE_FOLDERS);
    for (const folder of folders) {
      store.put(folder);
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB folder bulk put failed'));
  });
}

export async function idbEnqueueSync(entry: SyncQueueEntry): Promise<void> {
  await txPromise(STORE_SYNC_QUEUE, 'readwrite', (s) => s.put(entry));
}

export async function idbGetSyncQueue(): Promise<SyncQueueEntry[]> {
  return txPromise<SyncQueueEntry[]>(STORE_SYNC_QUEUE, 'readonly', (s) => s.getAll());
}

export async function idbClearSyncQueue(): Promise<void> {
  await txPromise(STORE_SYNC_QUEUE, 'readwrite', (s) => s.clear());
}

export async function idbGetMeta<T>(key: string): Promise<T | null> {
  const res = await txPromise<{ key: string; value: T } | undefined>(STORE_META, 'readonly', (s) => s.get(key));
  return res ? res.value : null;
}

export async function idbSetMeta<T>(key: string, value: T): Promise<void> {
  await txPromise(STORE_META, 'readwrite', (s) => s.put({ key, value }));
}

export async function idbGetSettings(): Promise<AppSettings> {
  const saved = await idbGetMeta<Partial<AppSettings>>('settings');
  return {
    theme: saved?.theme === 'dark' ? 'dark' : 'light',
    viewMode: saved?.viewMode === 'grid' ? 'grid' : 'list',
    autoSaveClipboard: Boolean(saved?.autoSaveClipboard),
    lastSyncedAt: saved?.lastSyncedAt ?? null,
  };
}

export async function idbSaveSettings(settings: AppSettings): Promise<void> {
  await idbSetMeta('settings', settings);
}

export async function idbWipeAllStores(keepWipedFlag = true): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE_ITEMS, STORE_FOLDERS, STORE_SYNC_QUEUE, STORE_META], 'readwrite');
    tx.objectStore(STORE_ITEMS).clear();
    tx.objectStore(STORE_FOLDERS).clear();
    tx.objectStore(STORE_SYNC_QUEUE).clear();
    tx.objectStore(STORE_META).clear();
    if (keepWipedFlag) {
      tx.objectStore(STORE_META).put({ key: 'wiped', value: true });
      tx.objectStore(STORE_META).put({ key: 'seeded', value: true });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Failed to wipe IndexedDB'));
  });
}
