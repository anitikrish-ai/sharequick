import type { ItemType, SavedItem } from '../types.ts';

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

const BARE_WEB_TLDS = new Set([
  'com',
  'org',
  'net',
  'io',
  'dev',
  'app',
  'ai',
  'co',
  'edu',
  'gov',
  'me',
  'info',
  'xyz',
  'uk',
  'in',
  'de',
  'fr',
  'ca',
  'au',
  'so',
  'gg',
  'sh',
  'tv',
  'fm',
  'to',
  'ly',
]);

export function sanitizeExternalUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function normalizeUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  let candidate = trimmed;

  if (/^www\./i.test(candidate)) {
    candidate = `https://${candidate}`;
  } else if (!/^https?:\/\//i.test(candidate) && !candidate.includes('@')) {
    const hostPart = candidate.split('/')[0].split('?')[0].split('#')[0];
    const labels = hostPart.toLowerCase().split('.');
    const tld = labels[labels.length - 1];
    if (
      labels.length >= 2 &&
      labels.every((l) => /^[a-z0-9-]+$/i.test(l) && l.length > 0) &&
      BARE_WEB_TLDS.has(tld)
    ) {
      candidate = `https://${candidate}`;
    }
  }

  try {
    const url = new URL(candidate);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      return null;
    }
    for (const key of Array.from(url.searchParams.keys())) {
      if (TRACKING_PARAMS.has(key.toLowerCase())) {
        url.searchParams.delete(key);
      }
    }
    if (url.pathname.length > 1 && url.pathname.endsWith('/')) {
      url.pathname = url.pathname.slice(0, -1);
    }
    return url.toString();
  } catch {
    return null;
  }
}

export function computeContentHash(content: string, url?: string | null): string {
  const inferredUrl = url ?? (!content.includes('\n') && !content.includes(' ') ? normalizeUrl(content) : null);
  const canonical = inferredUrl
    ? `url:${normalizeUrl(inferredUrl) ?? inferredUrl.trim().toLowerCase()}`
    : `text:${content.trim().replace(/\s+/g, ' ').toLowerCase()}`;

  // Dual 32-bit FNV-1a gives a deterministic 16-hex-char fingerprint across Node & browsers
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= ch + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function deriveTitleFromUrl(urlStr: string): string {
  try {
    const url = new URL(urlStr);
    const host = url.hostname.replace(/^www\./, '');
    const segments = url.pathname
      .split('/')
      .filter(Boolean)
      .map((seg) => decodeURIComponent(seg).replace(/[-_]+/g, ' ').trim())
      .filter(Boolean);

    if (segments.length === 0) {
      return host;
    }
    const last = segments[segments.length - 1];
    const cleanLast = last.replace(/\.(html|htm|php|aspx)$/i, '');
    const capitalized = cleanLast.charAt(0).toUpperCase() + cleanLast.slice(1);
    return `${host} — ${capitalized}`.slice(0, 120);
  } catch {
    return urlStr.slice(0, 80);
  }
}

export function extractLinkDetails(urlStr: string | null | undefined): {
  host: string;
  pathSummary: string | null;
  hasQuery: boolean;
} | null {
  const safe = sanitizeExternalUrl(urlStr);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.replace(/^www\./, '');
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : null;
    const pathSummary = path
      ? path.length > 36
        ? `${path.slice(0, 33)}...`
        : path
      : null;
    return {
      host,
      pathSummary,
      hasQuery: parsed.search.length > 1,
    };
  } catch {
    return null;
  }
}

export function getTextMetrics(text: string): {
  words: number;
  chars: number;
  lines: number;
} {
  const trimmed = text.trim();
  if (!trimmed) return { words: 0, chars: 0, lines: 0 };
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  const lines = trimmed.split(/\r?\n/).length;
  return { words, chars: trimmed.length, lines };
}

export function extractHashtags(text: string): string[] {
  const matches = text.match(/(?:^|\s)#([a-zA-Z][a-zA-Z0-9_-]{1,24})\b/g);
  if (!matches) return [];
  const unique = new Set<string>();
  for (const m of matches) {
    const tag = m.trim().slice(1).toLowerCase();
    if (tag) unique.add(tag);
  }
  return Array.from(unique).slice(0, 8);
}

export interface DetectedContent {
  title: string;
  content: string;
  url: string | null;
  domain: string | null;
  type: ItemType;
  language: null;
  tags: string[];
  contentHash: string;
}

export function detectContent(rawInput: string, customTitle?: string): DetectedContent {
  const trimmed = rawInput.trim();
  const inlineUrlMatch = trimmed.match(/https?:\/\/[^\s<>"{}|\\^`[\]]+/i);
  const singleLineUrl = !trimmed.includes('\n') && !trimmed.includes(' ') ? normalizeUrl(trimmed) : null;

  let url: string | null = singleLineUrl;
  let domain: string | null = null;
  let type: ItemType = 'note';

  if (!url && inlineUrlMatch) {
    const normalized = normalizeUrl(inlineUrlMatch[0]);
    if (normalized) {
      url = normalized;
    }
  }

  if (url) {
    try {
      domain = new URL(url).hostname.replace(/^www\./, '');
    } catch {
      domain = null;
    }
  }

  if (singleLineUrl) {
    type = 'link';
  } else if (url && trimmed.length < 280 && !trimmed.includes('\n')) {
    type = 'link';
  } else {
    type = 'note';
  }

  const tags = extractHashtags(trimmed);

  let title = (customTitle ?? '').trim();
  if (!title) {
    if (singleLineUrl) {
      title = deriveTitleFromUrl(singleLineUrl);
    } else {
      const firstLine = trimmed.split('\n')[0].trim();
      title = firstLine.length > 84 ? `${firstLine.slice(0, 81)}...` : firstLine || 'Untitled Note';
    }
  }

  const normalizedContent = singleLineUrl ?? trimmed;
  const contentHash = computeContentHash(normalizedContent, singleLineUrl ?? url);

  return {
    title,
    content: normalizedContent,
    url,
    domain,
    type,
    language: null,
    tags,
    contentHash,
  };
}

export function findDuplicateItem(
  items: SavedItem[],
  candidateHash: string,
  candidateUrl?: string | null,
): SavedItem | null {
  const normalizedCandidateUrl = candidateUrl ? normalizeUrl(candidateUrl) : null;
  for (const item of items) {
    if (item.deletedAt) continue;
    if (item.contentHash === candidateHash) {
      return item;
    }
    if (normalizedCandidateUrl && item.url) {
      const existingNorm = normalizeUrl(item.url);
      if (existingNorm && existingNorm === normalizedCandidateUrl) {
        return item;
      }
    }
  }
  return null;
}
