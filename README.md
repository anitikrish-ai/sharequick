# QuickSave

Cross-platform personal saving library for instantly capturing and accessing links and text notes across web, browser extensions, installable PWA, mobile share menus, and private email-to-save.

## Features

- **Instant Capture & Smart Detection**: Automatically classifies URLs (including bare domains) and text notes, extracts link domains/paths and text word counts, and strips tracking parameters.
- **Duplicate Guard**: Deterministic content hashing detects duplicate URLs and text before saving.
- **Organization & Search**: Folders/collections, `#tags`, pinning, list/grid views, and instant search (`/`).
- **Local-First Offline & Multi-Device Sync**: Instant IndexedDB storage + offline mutation queue + real-time Server-Sent Events (SSE), Supabase Realtime, and `BroadcastChannel` synchronization across tabs and devices.
- **Supabase Ready + Built-In SQLite Cloud Sync**: Runs out-of-the-box with WAL-mode `node:sqlite`, or seamlessly switches to Supabase Auth + PostgreSQL + Realtime when `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` are configured.
- **Email-to-Save**: Unique private email alias (`save+<token>@...`) with inbound webhook (`/api/email/inbound` and `supabase/functions/email-inbound`).
- **Sharing**: Public or password-protected share links with expiration dates and instant revocation (`/s/:slug`).
- **Import & Export**: Supports JSON backup/restore, Netscape HTML bookmarks, Markdown, CSV, and TXT.
- **Browser Extension (MV3)** & **Installable PWA**: Works on Chrome, Edge, Brave, Firefox MV3, and Android/iOS Share Sheets (`/share`).
- **Complete Data & Existence Wipe**: Type-to-confirm (`DELETE EVERYTHING`) permanently erases all local IndexedDB data, caches, and cloud records.

## Running Locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000`.

## Deploying with Supabase

1. Run `supabase/schema.sql` in your Supabase SQL Editor (creates tables, RLS policies, sharing/email/wipe RPCs, and Realtime).
2. Deploy `supabase/functions/email-inbound/index.ts` as an Edge Function if using email webhooks.
3. Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your `.env`, AI Studio Secrets, or hosting deployment environment.
4. Build and start:

```bash
npm run build
npm start
```

## Installing the Browser Extension

1. Download the extension bundle from **Sync & Access -> Extensions & Mobile** (or use the `extension/` folder directly).
2. Open `chrome://extensions` (Chrome/Edge/Brave) and enable **Developer Mode**.
3. Click **Load unpacked** and select the `extension/` folder.
