import test from 'node:test';
import assert from 'node:assert/strict';
import {
  exportItemsToCSV,
  exportItemsToHTMLBookmarks,
  exportItemsToJSON,
  exportItemsToMarkdown,
  exportItemsToTXT,
  parseImportContent,
} from './importExport';
import type { Folder, SavedItem } from '../types';

const sampleFolder: Folder = {
  id: 'f-1',
  userId: 'u-1',
  name: 'Engineering',
  color: '#2563eb',
  createdAt: '2026-12-10T00:00:00.000Z',
  updatedAt: '2026-12-10T00:00:00.000Z',
  deletedAt: null,
};

const sampleItems: SavedItem[] = [
  {
    id: 'i-1',
    userId: 'u-1',
    title: 'React Docs',
    content: 'https://react.dev/learn',
    url: 'https://react.dev/learn',
    domain: 'react.dev',
    type: 'link',
    language: null,
    tags: ['react', 'frontend'],
    folderId: 'f-1',
    isPinned: true,
    isFavorite: true,
    isArchived: false,
    contentHash: 'abc123',
    source: 'web',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'synced',
  },
  {
    id: 'i-2',
    userId: 'u-1',
    title: 'Checklist Note',
    content: 'Review reading notes and organize saved links.',
    url: null,
    domain: null,
    type: 'note',
    language: null,
    tags: ['notes'],
    folderId: null,
    isPinned: false,
    isFavorite: false,
    isArchived: false,
    contentHash: 'def456',
    source: 'paste',
    createdAt: '2026-12-11T00:00:00.000Z',
    updatedAt: '2026-12-11T00:00:00.000Z',
    deletedAt: null,
    syncStatus: 'synced',
  },
];

test('round-trips JSON export and import', () => {
  const json = exportItemsToJSON(sampleItems, [sampleFolder]);
  const parsed = parseImportContent(json, 'backup.json');
  assert.equal(parsed.folders.length, 1);
  assert.equal(parsed.folders[0].name, 'Engineering');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].folderName, 'Engineering');
});

test('round-trips Netscape HTML bookmarks with folders', () => {
  const html = exportItemsToHTMLBookmarks(sampleItems, [sampleFolder]);
  const parsed = parseImportContent(html, 'bookmarks.html');
  assert.equal(parsed.folders[0].name, 'Engineering');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].url, 'https://react.dev/learn');
  assert.equal(parsed.items[0].folderName, 'Engineering');
});

test('round-trips CSV export and import with comma escaping', () => {
  const csv = exportItemsToCSV(sampleItems, [sampleFolder]);
  const parsed = parseImportContent(csv, 'export.csv');
  assert.equal(parsed.items.length, 2);
  assert.equal(parsed.items[0].title, 'React Docs');
  assert.deepEqual(parsed.items[0].tags, ['react', 'frontend']);
});

test('exports and parses Markdown and TXT cleanly', () => {
  const md = exportItemsToMarkdown(sampleItems, [sampleFolder]);
  const parsedMd = parseImportContent(md, 'notes.md');
  assert.equal(parsedMd.items.length, 2);

  const txt = exportItemsToTXT(sampleItems, [sampleFolder]);
  const parsedTxt = parseImportContent(txt, 'notes.txt');
  assert.equal(parsedTxt.items.length, 2);
});
