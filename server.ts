import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response } from 'express';
import JSZip from 'jszip';
import { getDb } from './src/server/db.ts';
import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  requireAuth,
  setSessionCookie,
  verifyPassword,
  type AuthenticatedRequest,
} from './src/server/auth.ts';
import { detectContent } from './src/lib/detection.ts';

const app = express();
const PORT = Number(process.env.PORT ?? 3000);
const EMAIL_DOMAIN = process.env.QUICKSAVE_EMAIL_DOMAIN || 'save.quicksave.app';

app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// CORS headers for browser extension Bearer API requests (never wildcard on cookie-auth)
app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && (origin.startsWith('chrome-extension://') || origin.startsWith('moz-extension://'))) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
  }
  next();
});

// SSE subscriber registry keyed by userId
const sseClients = new Map<string, Set<Response>>();

function broadcastSyncEvent(userId: string, event: string, data: unknown): void {
  const clients = sseClients.get(userId);
  if (!clients || clients.size === 0) return;
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of clients) {
    try {
      res.write(payload);
    } catch {
      clients.delete(res);
    }
  }
}

function generateEmailAlias(): string {
  const token = crypto.randomBytes(5).toString('hex');
  return `save+${token}@${EMAIL_DOMAIN}`;
}

function rowToItem(row: Record<string, unknown>) {
  let tags: string[] = [];
  try {
    tags = JSON.parse(String(row.tags_json ?? '[]'));
  } catch {
    tags = [];
  }
  return {
    id: String(row.id),
    userId: String(row.user_id),
    title: String(row.title),
    content: String(row.content),
    url: row.url ? String(row.url) : null,
    domain: row.domain ? String(row.domain) : null,
    type: String(row.type) === 'link' ? 'link' : 'note',
    language: null,
    tags,
    folderId: row.folder_id ? String(row.folder_id) : null,
    isPinned: Boolean(row.is_pinned),
    isFavorite: Boolean(row.is_favorite),
    isArchived: Boolean(row.is_archived),
    contentHash: String(row.content_hash),
    source: String(row.source),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
    syncStatus: 'synced' as const,
  };
}

function rowToFolder(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    name: String(row.name),
    color: String(row.color),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    deletedAt: row.deleted_at ? String(row.deleted_at) : null,
  };
}

function rowToShare(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    slug: String(row.slug),
    targetType: String(row.target_type),
    targetId: String(row.target_id),
    title: String(row.title),
    hasPassword: Boolean(row.password_hash),
    expiresAt: row.expires_at ? String(row.expires_at) : null,
    isRevoked: Boolean(row.is_revoked),
    viewCount: Number(row.view_count ?? 0),
    createdAt: String(row.created_at),
  };
}

// ---------- Health ----------
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, engine: 'sqlite', timestamp: new Date().toISOString() });
});

// ---------- Auth Routes ----------
app.post('/api/auth/register', (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');
    const displayName = String(req.body?.displayName ?? '').trim() || email.split('@')[0] || 'User';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: 'Please enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      res.status(400).json({ error: 'Password must be at least 6 characters.' });
      return;
    }

    const db = getDb();
    const existing = db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    if (existing) {
      res.status(409).json({ error: 'An account with this email already exists.' });
      return;
    }

    const id = crypto.randomUUID();
    const emailAlias = generateEmailAlias();
    const now = new Date().toISOString();
    const passwordHash = hashPassword(password);

    db.prepare(
      'INSERT INTO users (id, email, display_name, password_hash, email_alias, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(id, email, displayName, passwordHash, emailAlias, now);

    const token = createSessionToken(id, email);
    setSessionCookie(req, res, token);

    res.status(201).json({
      user: {
        id,
        email,
        displayName,
        emailAlias,
        provider: 'cloud-sqlite',
        createdAt: now,
      },
      token,
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to create account.' });
  }
});

app.post('/api/auth/login', (req: Request, res: Response) => {
  try {
    const email = String(req.body?.email ?? '').trim().toLowerCase();
    const password = String(req.body?.password ?? '');

    if (!email || !password) {
      res.status(400).json({ error: 'Email and password are required.' });
      return;
    }

    const db = getDb();
    const user = db
      .prepare('SELECT id, email, display_name, password_hash, email_alias, created_at FROM users WHERE email = ?')
      .get(email) as Record<string, unknown> | undefined;

    if (!user || !verifyPassword(password, String(user.password_hash))) {
      res.status(401).json({ error: 'Invalid email or password.' });
      return;
    }

    const token = createSessionToken(String(user.id), String(user.email));
    setSessionCookie(req, res, token);

    res.json({
      user: {
        id: String(user.id),
        email: String(user.email),
        displayName: String(user.display_name),
        emailAlias: String(user.email_alias),
        provider: 'cloud-sqlite',
        createdAt: String(user.created_at),
      },
      token,
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Sign in failed.' });
  }
});

app.post('/api/auth/logout', (req: Request, res: Response) => {
  clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/auth/me', (req: AuthenticatedRequest, res: Response) => {
  const authHeader = req.headers.authorization;
  let hasToken = Boolean(authHeader && authHeader.startsWith('Bearer '));
  if (!hasToken && req.headers.cookie?.includes('qs_session=')) {
    hasToken = true;
  }
  if (!hasToken) {
    res.json({ user: null });
    return;
  }

  // Reuse requireAuth inline without failing with 401 when guest
  requireAuth(req, res, () => {
    const db = getDb();
    const user = db
      .prepare('SELECT id, email, display_name, email_alias, created_at FROM users WHERE id = ?')
      .get(req.auth!.uid) as Record<string, unknown> | undefined;

    if (!user) {
      clearSessionCookie(req, res);
      res.json({ user: null });
      return;
    }

    const token = createSessionToken(String(user.id), String(user.email));
    res.json({
      user: {
        id: String(user.id),
        email: String(user.email),
        displayName: String(user.display_name),
        emailAlias: String(user.email_alias),
        provider: 'cloud-sqlite',
        createdAt: String(user.created_at),
      },
      extensionToken: token,
    });
  });
});

app.post('/api/account/rotate-email-alias', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDb();
    const nextAlias = generateEmailAlias();
    db.prepare('UPDATE users SET email_alias = ? WHERE id = ?').run(nextAlias, req.auth!.uid);
    res.json({ emailAlias: nextAlias });
  } catch (err) {
    console.error('Rotate alias error:', err);
    res.status(500).json({ error: 'Could not rotate email alias.' });
  }
});

// ---------- Wipe Whole Existence (Clear All Data & Account) ----------
app.delete('/api/account/wipe', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const confirmation = String(req.body?.confirmation ?? '').trim();
    if (confirmation !== 'DELETE EVERYTHING') {
      res.status(400).json({
        error: 'Confirmation phrase mismatch. Type DELETE EVERYTHING to confirm.',
      });
      return;
    }

    const uid = req.auth!.uid;
    const db = getDb();

    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM email_logs WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM share_links WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM saved_items WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM folders WHERE user_id = ?').run(uid);
      db.prepare('DELETE FROM users WHERE id = ?').run(uid);
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    broadcastSyncEvent(uid, 'wiped', { wipedAt: new Date().toISOString() });
    clearSessionCookie(req, res);
    res.json({ wiped: true });
  } catch (err) {
    console.error('Wipe account error:', err);
    res.status(500).json({ error: 'Failed to wipe account data.' });
  }
});

// ---------- Real-Time SSE Sync Stream ----------
app.get('/api/sync/stream', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  const uid = req.auth!.uid;
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  let set = sseClients.get(uid);
  if (!set) {
    set = new Set();
    sseClients.set(uid, set);
  }
  set.add(res);
  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true })}\n\n`);

  const keepAlive = setInterval(() => {
    try {
      res.write(': keepalive\n\n');
    } catch {
      clearInterval(keepAlive);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepAlive);
    set?.delete(res);
    if (set && set.size === 0) {
      sseClients.delete(uid);
    }
  });
});

// ---------- Library Fetch & Sync Push ----------
app.get('/api/library', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.auth!.uid;
    const db = getDb();
    const items = db
      .prepare('SELECT * FROM saved_items WHERE user_id = ? ORDER BY updated_at DESC')
      .all(uid)
      .map((r) => rowToItem(r as Record<string, unknown>));

    const folders = db
      .prepare('SELECT * FROM folders WHERE user_id = ? ORDER BY created_at ASC')
      .all(uid)
      .map((r) => rowToFolder(r as Record<string, unknown>));

    const shares = db
      .prepare('SELECT * FROM share_links WHERE user_id = ? ORDER BY created_at DESC')
      .all(uid)
      .map((r) => rowToShare(r as Record<string, unknown>));

    const emailLogs = db
      .prepare('SELECT id, from_email, subject, item_id, received_at FROM email_logs WHERE user_id = ? ORDER BY received_at DESC LIMIT 20')
      .all(uid)
      .map((r) => ({
        id: String((r as Record<string, unknown>).id),
        fromEmail: String((r as Record<string, unknown>).from_email),
        subject: String((r as Record<string, unknown>).subject),
        itemId: (r as Record<string, unknown>).item_id ? String((r as Record<string, unknown>).item_id) : null,
        receivedAt: String((r as Record<string, unknown>).received_at),
      }));

    res.json({
      items,
      folders,
      shares,
      emailLogs,
      serverTime: new Date().toISOString(),
    });
  } catch (err) {
    console.error('Fetch library error:', err);
    res.status(500).json({ error: 'Failed to load library.' });
  }
});

app.post('/api/sync/push', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.auth!.uid;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const folders = Array.isArray(req.body?.folders) ? req.body.folders : [];
    const db = getDb();

    const upsertFolderStmt = db.prepare(`
      INSERT INTO folders (id, user_id, name, color, created_at, updated_at, deleted_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        name = excluded.name,
        color = excluded.color,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
      WHERE folders.user_id = excluded.user_id AND excluded.updated_at >= folders.updated_at
    `);

    const upsertItemStmt = db.prepare(`
      INSERT INTO saved_items (
        id, user_id, title, content, url, domain, type, language,
        tags_json, folder_id, is_pinned, is_favorite, is_archived,
        content_hash, source, created_at, updated_at, deleted_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(id) DO UPDATE SET
        title = excluded.title,
        content = excluded.content,
        url = excluded.url,
        domain = excluded.domain,
        type = excluded.type,
        language = excluded.language,
        tags_json = excluded.tags_json,
        folder_id = excluded.folder_id,
        is_pinned = excluded.is_pinned,
        is_favorite = excluded.is_favorite,
        is_archived = excluded.is_archived,
        content_hash = excluded.content_hash,
        source = excluded.source,
        updated_at = excluded.updated_at,
        deleted_at = excluded.deleted_at
      WHERE saved_items.user_id = excluded.user_id AND excluded.updated_at >= saved_items.updated_at
    `);

    db.exec('BEGIN');
    try {
      for (const f of folders) {
        if (!f?.id || !f?.name) continue;
        const now = new Date().toISOString();
        upsertFolderStmt.run(
          String(f.id),
          uid,
          String(f.name).slice(0, 80),
          String(f.color || '#2563eb'),
          String(f.createdAt || now),
          String(f.updatedAt || now),
          f.deletedAt ? String(f.deletedAt) : null,
        );
      }

      for (const item of items) {
        if (!item?.id || typeof item.content !== 'string') continue;
        const now = new Date().toISOString();
        upsertItemStmt.run(
          String(item.id),
          uid,
          String(item.title || 'Untitled').slice(0, 200),
          String(item.content),
          item.url ? String(item.url) : null,
          item.domain ? String(item.domain) : null,
          item.type === 'link' ? 'link' : 'note',
          null,
          JSON.stringify(Array.isArray(item.tags) ? item.tags.map(String) : []),
          item.folderId ? String(item.folderId) : null,
          item.isPinned ? 1 : 0,
          item.isFavorite ? 1 : 0,
          item.isArchived ? 1 : 0,
          String(item.contentHash || ''),
          String(item.source || 'web'),
          String(item.createdAt || now),
          String(item.updatedAt || now),
          item.deletedAt ? String(item.deletedAt) : null,
        );
      }
      db.exec('COMMIT');
    } catch (txErr) {
      db.exec('ROLLBACK');
      throw txErr;
    }

    broadcastSyncEvent(uid, 'sync', { updatedAt: new Date().toISOString() });
    res.json({ synced: true, count: items.length + folders.length });
  } catch (err) {
    console.error('Sync push error:', err);
    res.status(500).json({ error: 'Sync push failed.' });
  }
});

// ---------- Quick Save Endpoint (used by Web, Browser Extension & API) ----------
app.post('/api/items', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.auth!.uid;
    const rawContent = String(req.body?.content ?? req.body?.url ?? '').trim();
    if (!rawContent) {
      res.status(400).json({ error: 'Content or URL is required.' });
      return;
    }
    const customTitle = typeof req.body?.title === 'string' ? req.body.title : undefined;
    const allowDuplicate = Boolean(req.body?.allowDuplicate);
    const detected = detectContent(rawContent, customTitle);
    const db = getDb();

    if (!allowDuplicate) {
      const existing = db
        .prepare('SELECT id, title FROM saved_items WHERE user_id = ? AND deleted_at IS NULL AND content_hash = ? LIMIT 1')
        .get(uid, detected.contentHash) as Record<string, unknown> | undefined;
      if (existing) {
        res.status(409).json({
          error: 'Duplicate item detected.',
          duplicateId: String(existing.id),
          duplicateTitle: String(existing.title),
        });
        return;
      }
    }

    const id = String(req.body?.id || crypto.randomUUID());
    const now = new Date().toISOString();
    const tags = Array.isArray(req.body?.tags) ? req.body.tags.map(String) : detected.tags;
    const folderId = req.body?.folderId ? String(req.body.folderId) : null;
    const source = String(req.body?.source || 'extension');

    db.prepare(`
      INSERT INTO saved_items (
        id, user_id, title, content, url, domain, type, language,
        tags_json, folder_id, is_pinned, is_favorite, is_archived,
        content_hash, source, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 0, ?, ?, ?, ?, NULL)
    `).run(
      id,
      uid,
      detected.title,
      detected.content,
      detected.url,
      detected.domain,
      detected.type,
      detected.language,
      JSON.stringify(tags),
      folderId,
      detected.contentHash,
      source,
      now,
      now,
    );

    const saved = db.prepare('SELECT * FROM saved_items WHERE id = ?').get(id) as Record<string, unknown>;
    const item = rowToItem(saved);
    broadcastSyncEvent(uid, 'sync', { updatedAt: now, itemId: id });
    res.status(201).json({ item });
  } catch (err) {
    console.error('Create item error:', err);
    res.status(500).json({ error: 'Failed to save item.' });
  }
});

// ---------- Share Links (Individual Item or Entire Folder, Optional Password + Expiry + Revoke) ----------
app.post('/api/shares', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const uid = req.auth!.uid;
    const targetType = req.body?.targetType === 'folder' ? 'folder' : 'item';
    const targetId = String(req.body?.targetId ?? '').trim();
    const title = String(req.body?.title ?? 'Shared Collection').trim();
    const password = typeof req.body?.password === 'string' && req.body.password.length > 0
      ? req.body.password
      : null;
    const expiresAt = typeof req.body?.expiresAt === 'string' && req.body.expiresAt.length > 0
      ? new Date(req.body.expiresAt).toISOString()
      : null;

    if (!targetId) {
      res.status(400).json({ error: 'Target ID is required.' });
      return;
    }

    const db = getDb();
    if (targetType === 'item') {
      const own = db
        .prepare('SELECT id FROM saved_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(targetId, uid);
      if (!own) {
        res.status(404).json({ error: 'Item not found.' });
        return;
      }
    } else {
      const own = db
        .prepare('SELECT id FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
        .get(targetId, uid);
      if (!own) {
        res.status(404).json({ error: 'Folder not found.' });
        return;
      }
    }

    const id = crypto.randomUUID();
    const slug = crypto.randomBytes(6).toString('base64url');
    const now = new Date().toISOString();
    const passwordHash = password ? hashPassword(password) : null;

    db.prepare(`
      INSERT INTO share_links (
        id, slug, user_id, target_type, target_id, title, password_hash, expires_at, is_revoked, view_count, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?)
    `).run(id, slug, uid, targetType, targetId, title, passwordHash, expiresAt, now);

    const created = db.prepare('SELECT * FROM share_links WHERE id = ?').get(id) as Record<string, unknown>;
    res.status(201).json({ share: rowToShare(created) });
  } catch (err) {
    console.error('Create share error:', err);
    res.status(500).json({ error: 'Failed to create share link.' });
  }
});

app.post('/api/shares/:id/revoke', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDb();
    const result = db
      .prepare('UPDATE share_links SET is_revoked = 1 WHERE id = ? AND user_id = ?')
      .run(req.params.id, req.auth!.uid);
    if (result.changes === 0) {
      res.status(404).json({ error: 'Share link not found.' });
      return;
    }
    res.json({ revoked: true });
  } catch (err) {
    console.error('Revoke share error:', err);
    res.status(500).json({ error: 'Failed to revoke share link.' });
  }
});

app.delete('/api/shares/:id', requireAuth, (req: AuthenticatedRequest, res: Response) => {
  try {
    const db = getDb();
    db.prepare('DELETE FROM share_links WHERE id = ? AND user_id = ?').run(req.params.id, req.auth!.uid);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete share error:', err);
    res.status(500).json({ error: 'Failed to delete share link.' });
  }
});

function loadSharedPayload(db: ReturnType<typeof getDb>, shareRow: Record<string, unknown>) {
  const targetType = String(shareRow.target_type);
  const targetId = String(shareRow.target_id);
  const uid = String(shareRow.user_id);

  if (targetType === 'item') {
    const item = db
      .prepare('SELECT * FROM saved_items WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
      .get(targetId, uid) as Record<string, unknown> | undefined;
    return {
      share: rowToShare(shareRow),
      items: item ? [rowToItem(item)] : [],
      folder: null,
    };
  }

  const folder = db
    .prepare('SELECT * FROM folders WHERE id = ? AND user_id = ? AND deleted_at IS NULL')
    .get(targetId, uid) as Record<string, unknown> | undefined;

  const items = db
    .prepare('SELECT * FROM saved_items WHERE folder_id = ? AND user_id = ? AND deleted_at IS NULL ORDER BY is_pinned DESC, updated_at DESC')
    .all(targetId, uid)
    .map((r) => rowToItem(r as Record<string, unknown>));

  return {
    share: rowToShare(shareRow),
    folder: folder ? rowToFolder(folder) : null,
    items,
  };
}

app.get('/api/public/shares/:slug', (req: Request, res: Response) => {
  try {
    const db = getDb();
    const row = db.prepare('SELECT * FROM share_links WHERE slug = ?').get(req.params.slug) as
      | Record<string, unknown>
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Shared link not found.' });
      return;
    }
    if (Boolean(row.is_revoked)) {
      res.status(410).json({ error: 'This shared link has been revoked by its owner.' });
      return;
    }
    if (row.expires_at && new Date(String(row.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This shared link has expired.' });
      return;
    }

    if (row.password_hash) {
      res.json({
        requiresPassword: true,
        share: rowToShare(row),
      });
      return;
    }

    db.prepare('UPDATE share_links SET view_count = view_count + 1 WHERE id = ?').run(String(row.id));
    const updatedRow = db.prepare('SELECT * FROM share_links WHERE id = ?').get(String(row.id)) as Record<string, unknown>;
    res.json({
      requiresPassword: false,
      ...loadSharedPayload(db, updatedRow),
    });
  } catch (err) {
    console.error('Public share fetch error:', err);
    res.status(500).json({ error: 'Failed to load shared content.' });
  }
});

app.post('/api/public/shares/:slug/unlock', (req: Request, res: Response) => {
  try {
    const password = String(req.body?.password ?? '');
    const db = getDb();
    const row = db.prepare('SELECT * FROM share_links WHERE slug = ?').get(req.params.slug) as
      | Record<string, unknown>
      | undefined;

    if (!row) {
      res.status(404).json({ error: 'Shared link not found.' });
      return;
    }
    if (Boolean(row.is_revoked)) {
      res.status(410).json({ error: 'This shared link has been revoked.' });
      return;
    }
    if (row.expires_at && new Date(String(row.expires_at)).getTime() < Date.now()) {
      res.status(410).json({ error: 'This shared link has expired.' });
      return;
    }

    if (row.password_hash && !verifyPassword(password, String(row.password_hash))) {
      res.status(401).json({ error: 'Incorrect password.' });
      return;
    }

    db.prepare('UPDATE share_links SET view_count = view_count + 1 WHERE id = ?').run(String(row.id));
    const updatedRow = db.prepare('SELECT * FROM share_links WHERE id = ?').get(String(row.id)) as Record<string, unknown>;
    res.json({
      requiresPassword: false,
      ...loadSharedPayload(db, updatedRow),
    });
  } catch (err) {
    console.error('Unlock share error:', err);
    res.status(500).json({ error: 'Failed to unlock shared link.' });
  }
});

// ---------- Email-to-Save Inbound Webhook & Direct Inbox ----------
app.post('/api/email/inbound', (req: AuthenticatedRequest, res: Response) => {
  try {
    const configuredSecret = process.env.QUICKSAVE_EMAIL_WEBHOOK_SECRET;
    const providedSecret = req.headers['x-quicksave-webhook-secret'];
    const db = getDb();

    const toAddress = String(req.body?.to ?? req.body?.recipient ?? '').trim().toLowerCase();
    const fromEmail = String(req.body?.from ?? req.body?.sender ?? 'unknown@sender').trim();
    const subject = String(req.body?.subject ?? '').trim();
    const rawBody = String(req.body?.text ?? req.body?.body ?? req.body?.html ?? '').trim();

    if (!toAddress || !rawBody) {
      res.status(400).json({ error: 'Recipient email alias and message body are required.' });
      return;
    }

    // Either external webhook with valid secret OR authenticated user sending to their own alias
    let targetUser = db
      .prepare('SELECT id, email_alias FROM users WHERE lower(email_alias) = ?')
      .get(toAddress) as Record<string, unknown> | undefined;

    if (configuredSecret && providedSecret === configuredSecret) {
      if (!targetUser) {
        res.status(404).json({ error: 'Unknown QuickSave email alias.' });
        return;
      }
    } else {
      // Require authenticated user matching the alias
      let verified = false;
      requireAuth(req, res, () => {
        verified = true;
      });
      if (!verified) return;
      if (!targetUser || String(targetUser.id) !== req.auth!.uid) {
        res.status(403).json({ error: 'Email alias does not belong to your account.' });
        return;
      }
    }

    const uid = String(targetUser.id);
    const detected = detectContent(rawBody, subject || undefined);
    const itemId = crypto.randomUUID();
    const now = new Date().toISOString();
    const tags = Array.from(new Set([...detected.tags, 'email']));

    db.prepare(`
      INSERT INTO saved_items (
        id, user_id, title, content, url, domain, type, language,
        tags_json, folder_id, is_pinned, is_favorite, is_archived,
        content_hash, source, created_at, updated_at, deleted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, 0, 0, ?, 'email', ?, ?, NULL)
    `).run(
      itemId,
      uid,
      detected.title,
      detected.content,
      detected.url,
      detected.domain,
      detected.type,
      detected.language,
      JSON.stringify(tags),
      detected.contentHash,
      now,
      now,
    );

    db.prepare(
      'INSERT INTO email_logs (id, user_id, from_email, subject, item_id, received_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).run(crypto.randomUUID(), uid, fromEmail, subject || detected.title, itemId, now);

    const savedRow = db.prepare('SELECT * FROM saved_items WHERE id = ?').get(itemId) as Record<string, unknown>;
    const item = rowToItem(savedRow);
    broadcastSyncEvent(uid, 'sync', { updatedAt: now, itemId, source: 'email' });
    res.status(201).json({ saved: true, item });
  } catch (err) {
    console.error('Inbound email error:', err);
    res.status(500).json({ error: 'Failed to process inbound email.' });
  }
});

// ---------- Ready-to-Deploy & Browser Extension ZIP Downloads ----------
function addDirToZip(zip: JSZip, fsDir: string, zipPrefix: string, excludeDirs: Set<string>) {
  if (!fs.existsSync(fsDir)) return;
  const entries = fs.readdirSync(fsDir, { withFileTypes: true });
  for (const entry of entries) {
    if (excludeDirs.has(entry.name) || entry.name.startsWith('.env') && entry.name !== '.env.example') continue;
    const fullPath = path.join(fsDir, entry.name);
    const relPath = zipPrefix ? `${zipPrefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      addDirToZip(zip, fullPath, relPath, excludeDirs);
    } else if (entry.isFile()) {
      zip.file(relPath, fs.readFileSync(fullPath));
    }
  }
}

app.get('/api/bundle/extension.zip', async (_req, res) => {
  try {
    const extDir = path.resolve(process.cwd(), 'extension');
    if (!fs.existsSync(extDir)) {
      res.status(404).json({ error: 'Extension files not found.' });
      return;
    }
    const zip = new JSZip();
    addDirToZip(zip, extDir, '', new Set());
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="quicksave-extension-mv3.zip"');
    res.send(buffer);
  } catch (err) {
    console.error('Extension ZIP error:', err);
    res.status(500).json({ error: 'Failed to build extension archive.' });
  }
});

app.get('/api/bundle/project.zip', async (_req, res) => {
  try {
    const rootDir = process.cwd();
    const exclude = new Set(['node_modules', 'dist', 'dev-dist', '.data', '.git', '.aistudio', '.playwright-cli', '.DS_Store']);
    const zip = new JSZip();
    addDirToZip(zip, rootDir, 'quicksave', exclude);
    const buffer = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="quicksave-ready-to-deploy.zip"');
    res.send(buffer);
  } catch (err) {
    console.error('Project ZIP error:', err);
    res.status(500).json({ error: 'Failed to build project deployment archive.' });
  }
});

// ---------- Frontend Middleware / Static Serving ----------
async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: false },
      appType: 'spa',
    });
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript').send(`
const sheetsMap = new Map();
export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    document.head.appendChild(style);
    sheetsMap.set(id, style);
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
}
export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}
export function createHotContext() {
  return {
    data: {},
    accept() {},
    dispose() {},
    prune() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}
export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return pathname + '?' + queryToInject + (search ? '&' + search.slice(1) : '') + (hash || '');
}
export class ErrorOverlay extends HTMLElement {}
`);
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`QuickSave server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start QuickSave server:', err);
  process.exit(1);
});
