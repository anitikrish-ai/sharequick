import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeContentHash,
  detectContent,
  extractLinkDetails,
  findDuplicateItem,
  getTextMetrics,
  normalizeUrl,
  sanitizeExternalUrl,
} from './detection';
import type { SavedItem } from '../types';

test('normalizeUrl strips tracking params and trailing slash', () => {
  const result = normalizeUrl('https://example.com/docs/intro/?utm_source=twitter&ref=abc');
  assert.equal(result, 'https://example.com/docs/intro?ref=abc');
  assert.equal(normalizeUrl('supabase.com/docs'), 'https://supabase.com/docs');
  assert.equal(normalizeUrl('schema.sql'), null);
});

test('sanitizeExternalUrl blocks javascript: and data: schemes', () => {
  assert.equal(sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeExternalUrl('data:text/html,<script>'), null);
  assert.equal(sanitizeExternalUrl('https://react.dev/learn'), 'https://react.dev/learn');
});

test('detectContent classifies URLs (including bare domains) and derives details', () => {
  const detected = detectContent('https://react.dev/reference/react/useEffect');
  assert.equal(detected.type, 'link');
  assert.equal(detected.domain, 'react.dev');
  assert.ok(detected.title.includes('react.dev'));

  const bare = detectContent('github.com/supabase/supabase');
  assert.equal(bare.type, 'link');
  assert.equal(bare.url, 'https://github.com/supabase/supabase');
  const details = extractLinkDetails(bare.url);
  assert.equal(details?.host, 'github.com');
  assert.equal(details?.pathSummary, '/supabase/supabase');
});

test('detectContent classifies non-URL text as note without code mode and computes metrics', () => {
  const plainNote = detectContent('Pick up oat milk, coffee beans, and read the latest article.');
  assert.equal(plainNote.type, 'note');
  assert.equal(plainNote.language, null);
  assert.equal(getTextMetrics(plainNote.content).words, 11);

  const codeLikeText = detectContent(`SELECT id, title FROM saved_items WHERE user_id = '123';`);
  assert.equal(codeLikeText.type, 'note');
  assert.equal(codeLikeText.language, null);
});

test('findDuplicateItem detects duplicate URLs even with tracking parameters', () => {
  const first = detectContent('https://news.ycombinator.com/item?id=42');
  const existing: SavedItem = {
    id: 'item-1',
    userId: 'u1',
    title: first.title,
    content: first.content,
    url: first.url,
    domain: first.domain,
    type: first.type,
    language: first.language,
    tags: [],
    folderId: null,
    isPinned: false,
    isFavorite: false,
    isArchived: false,
    contentHash: first.contentHash,
    source: 'web',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    deletedAt: null,
    syncStatus: 'synced',
  };

  const second = detectContent('https://news.ycombinator.com/item?id=42&utm_source=share');
  const dup = findDuplicateItem([existing], second.contentHash, second.url);
  assert.equal(dup?.id, 'item-1');
  assert.equal(computeContentHash('https://a.com'), computeContentHash('https://a.com/'));
});
