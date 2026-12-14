import type { Folder, ParsedImportResult, SavedItem } from '../types.ts';
import { detectContent } from './detection.ts';

function escapeCsvCell(value: string): string {
  const needsQuotes = /[",\n\r]/.test(value);
  const escaped = value.replace(/"/g, '""');
  return needsQuotes ? `"${escaped}"` : escaped;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function unescapeHtml(value: string): string {
  return value
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

export function exportItemsToJSON(items: SavedItem[], folders: Folder[]): string {
  return JSON.stringify(
    {
      app: 'QuickSave',
      version: 1,
      exportedAt: new Date().toISOString(),
      folders: folders.filter((f) => !f.deletedAt),
      items: items.filter((i) => !i.deletedAt),
    },
    null,
    2,
  );
}

export function exportItemsToTXT(items: SavedItem[], folders: Folder[]): string {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  return items
    .filter((i) => !i.deletedAt)
    .map((item) => {
      const folderName = item.folderId ? folderMap.get(item.folderId) : null;
      const meta = [
        item.type.toUpperCase(),
        folderName ? `Folder: ${folderName}` : null,
        item.tags.length > 0 ? `Tags: ${item.tags.join(', ')}` : null,
        `Saved: ${item.createdAt}`,
      ]
        .filter(Boolean)
        .join(' | ');
      const lines = [`=== ${item.title} ===`, meta];
      if (item.url && item.url !== item.content) {
        lines.push(`URL: ${item.url}`);
      }
      lines.push(item.content, '');
      return lines.join('\n');
    })
    .join('\n');
}

export function exportItemsToCSV(items: SavedItem[], folders: Folder[]): string {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const header = ['title', 'type', 'url', 'content', 'folder', 'tags', 'pinned', 'favorite', 'createdAt'];
  const rows = items
    .filter((i) => !i.deletedAt)
    .map((item) => [
      item.title,
      item.type,
      item.url ?? '',
      item.content,
      item.folderId ? (folderMap.get(item.folderId) ?? '') : '',
      item.tags.join(';'),
      item.isPinned ? 'true' : 'false',
      item.isFavorite ? 'true' : 'false',
      item.createdAt,
    ]);
  return [header, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}

export function exportItemsToMarkdown(items: SavedItem[], folders: Folder[]): string {
  const folderMap = new Map(folders.map((f) => [f.id, f.name]));
  const active = items.filter((i) => !i.deletedAt);
  const lines: string[] = [`# QuickSave Library`, '', `Exported ${active.length} items on ${new Date().toISOString()}`, ''];

  for (const item of active) {
    const folderName = item.folderId ? folderMap.get(item.folderId) : null;
    lines.push(`## ${item.title}`);
    const metaParts: string[] = [`Type: ${item.type}`];
    if (folderName) metaParts.push(`Folder: ${folderName}`);
    if (item.tags.length > 0) metaParts.push(`Tags: ${item.tags.map((t) => `#${t}`).join(' ')}`);
    lines.push(`_${metaParts.join(' · ')}_`, '');

    if (item.url) {
      lines.push(`[${item.url}](${item.url})`, '');
    }
    if (item.content !== item.url) {
      lines.push(item.content, '');
    }
  }
  return lines.join('\n');
}

export function exportItemsToHTMLBookmarks(items: SavedItem[], folders: Folder[]): string {
  const activeFolders = folders.filter((f) => !f.deletedAt);
  const activeItems = items.filter((i) => !i.deletedAt);
  const folderBuckets = new Map<string, SavedItem[]>();
  const unfiled: SavedItem[] = [];

  for (const item of activeItems) {
    if (item.folderId && activeFolders.some((f) => f.id === item.folderId)) {
      const list = folderBuckets.get(item.folderId) ?? [];
      list.push(item);
      folderBuckets.set(item.folderId, list);
    } else {
      unfiled.push(item);
    }
  }

  const renderItem = (item: SavedItem) => {
    const ts = Math.floor(new Date(item.createdAt).getTime() / 1000) || Math.floor(Date.now() / 1000);
    const href = item.url ?? `https://quicksave.local/note/${encodeURIComponent(item.id)}`;
    const tagsAttr = item.tags.length > 0 ? ` TAGS="${escapeHtml(item.tags.join(','))}"` : '';
    const noteLine =
      item.content && item.content !== item.url
        ? `\n        <DD>${escapeHtml(item.content.replace(/\n/g, ' '))}`
        : '';
    return `        <DT><A HREF="${escapeHtml(href)}" ADD_DATE="${ts}"${tagsAttr}>${escapeHtml(item.title)}</A>${noteLine}`;
  };

  const parts: string[] = [
    '<!DOCTYPE NETSCAPE-Bookmark-file-1>',
    '<META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">',
    '<TITLE>QuickSave Bookmarks</TITLE>',
    '<H1>QuickSave Library</H1>',
    '<DL><p>',
  ];

  for (const folder of activeFolders) {
    const bucket = folderBuckets.get(folder.id) ?? [];
    if (bucket.length === 0) continue;
    const ts = Math.floor(new Date(folder.createdAt).getTime() / 1000) || Math.floor(Date.now() / 1000);
    parts.push(`    <DT><H3 ADD_DATE="${ts}">${escapeHtml(folder.name)}</H3>`);
    parts.push('    <DL><p>');
    for (const item of bucket) {
      parts.push(renderItem(item));
    }
    parts.push('    </DL><p>');
  }

  for (const item of unfiled) {
    parts.push(renderItem(item).replace(/^ {8}/, '    '));
  }

  parts.push('</DL><p>');
  return parts.join('\n');
}

function parseCsvRows(raw: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    const next = raw[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

export function parseImportContent(rawText: string, filename = ''): ParsedImportResult {
  const trimmed = rawText.trim();
  const ext = filename.toLowerCase().split('.').pop() ?? '';

  if (!trimmed) {
    return { folders: [], items: [] };
  }

  // 1. JSON
  if (ext === 'json' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      const folderIdToName = new Map<string, string>();
      const folders: Array<{ name: string; color?: string }> = [];
      if (Array.isArray(parsed.folders)) {
        for (const f of parsed.folders) {
          if (f && typeof f.name === 'string' && f.name.trim()) {
            folders.push({ name: f.name.trim(), color: typeof f.color === 'string' ? f.color : undefined });
            if (typeof f.id === 'string') {
              folderIdToName.set(f.id, f.name.trim());
            }
          }
        }
      }
      const rawItems = Array.isArray(parsed) ? parsed : Array.isArray(parsed.items) ? parsed.items : [];
      const items = rawItems
        .filter((item: unknown): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
        .map((item: Record<string, unknown>) => {
          const content = String(item.content ?? item.url ?? item.title ?? '').trim();
          const detected = detectContent(content, typeof item.title === 'string' ? item.title : undefined);
          const folderName =
            typeof item.folderName === 'string'
              ? item.folderName
              : typeof item.folderId === 'string'
                ? folderIdToName.get(item.folderId) ?? null
                : null;
          return {
            title: detected.title,
            content: detected.content,
            url: typeof item.url === 'string' ? item.url : detected.url,
            type:
              item.type === 'link'
                ? 'link'
                : item.type === 'note' || item.type === 'code' || item.type === 'snippet'
                  ? 'note'
                  : detected.type,
            tags: Array.isArray(item.tags) ? item.tags.map(String) : detected.tags,
            folderName,
            isPinned: Boolean(item.isPinned),
            isFavorite: Boolean(item.isFavorite),
            createdAt: typeof item.createdAt === 'string' ? item.createdAt : undefined,
          };
        })
        .filter((i: { content: string }) => i.content.length > 0);
      return { folders, items };
    } catch {
      // fall through
    }
  }

  // 2. Netscape HTML Bookmarks
  if (ext === 'html' || ext === 'htm' || /<!DOCTYPE\s+NETSCAPE-Bookmark-file-1|<A\s+HREF=/i.test(trimmed)) {
    const folders: Array<{ name: string }> = [];
    const seenFolders = new Set<string>();
    const items: ParsedImportResult['items'] = [];
    const folderStack: string[] = [];

    const lines = trimmed.split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const h3Match = line.match(/<H3[^>]*>(.*?)<\/H3>/i);
      if (h3Match) {
        const folderName = unescapeHtml(h3Match[1].trim());
        if (folderName) {
          folderStack.push(folderName);
          if (!seenFolders.has(folderName)) {
            seenFolders.add(folderName);
            folders.push({ name: folderName });
          }
        }
        continue;
      }
      if (/<\/DL>/i.test(line) && folderStack.length > 0) {
        folderStack.pop();
        continue;
      }
      const linkMatch = line.match(/<A\s+([^>]*)>(.*?)<\/A>/i);
      if (linkMatch) {
        const attrs = linkMatch[1];
        const title = unescapeHtml(linkMatch[2].trim()) || 'Bookmark';
        const hrefMatch = attrs.match(/HREF="([^"]+)"/i);
        const tagsMatch = attrs.match(/TAGS="([^"]+)"/i);
        const href = hrefMatch ? unescapeHtml(hrefMatch[1]) : '';
        const nextLine = lines[i + 1] ?? '';
        const ddMatch = nextLine.match(/<DD>(.*)$/i);
        const extraDesc = ddMatch ? unescapeHtml(ddMatch[1].trim()) : '';

        const isInternalNote = href.startsWith('https://quicksave.local/note/');
        const content = isInternalNote ? extraDesc || title : extraDesc ? `${href}\n${extraDesc}` : href;
        if (!content) continue;

        items.push({
          title,
          content,
          url: isInternalNote ? null : href,
          type: isInternalNote ? 'note' : 'link',
          tags: tagsMatch ? tagsMatch[1].split(',').map((t) => t.trim()).filter(Boolean) : [],
          folderName: folderStack.length > 0 ? folderStack[folderStack.length - 1] : null,
        });
      }
    }
    return { folders, items };
  }

  // 3. CSV
  if (ext === 'csv') {
    const rows = parseCsvRows(trimmed);
    if (rows.length >= 2) {
      const headers = rows[0].map((h) => h.trim().toLowerCase());
      const idx = (name: string) => headers.indexOf(name);
      const items: ParsedImportResult['items'] = [];
      const foldersSet = new Set<string>();

      for (let r = 1; r < rows.length; r++) {
        const cols = rows[r];
        const content = (cols[idx('content')] ?? cols[idx('url')] ?? cols[0] ?? '').trim();
        const urlVal = idx('url') >= 0 ? cols[idx('url')]?.trim() || null : null;
        const titleVal = idx('title') >= 0 ? cols[idx('title')]?.trim() : undefined;
        if (!content && !urlVal) continue;
        const detected = detectContent(content || urlVal || '', titleVal);
        const folderName = idx('folder') >= 0 ? cols[idx('folder')]?.trim() || null : null;
        if (folderName) foldersSet.add(folderName);
        const tagsRaw = idx('tags') >= 0 ? cols[idx('tags')] ?? '' : '';
        items.push({
          title: detected.title,
          content: detected.content,
          url: urlVal ?? detected.url,
          type: detected.type,
          tags: tagsRaw ? tagsRaw.split(/[;,]/).map((t) => t.trim()).filter(Boolean) : detected.tags,
          folderName,
          isPinned: idx('pinned') >= 0 ? cols[idx('pinned')]?.trim() === 'true' : false,
          isFavorite: idx('favorite') >= 0 ? cols[idx('favorite')]?.trim() === 'true' : false,
        });
      }
      return {
        folders: Array.from(foldersSet).map((name) => ({ name })),
        items,
      };
    }
  }

  // 4. Markdown
  if (ext === 'md' || ext === 'markdown' || /^#{1,3}\s+/m.test(trimmed)) {
    const sections = trimmed.split(/\n(?=##\s+)/);
    const items: ParsedImportResult['items'] = [];
    for (const sec of sections) {
      const lines = sec.trim().split('\n');
      if (lines.length === 0) continue;
      if (lines[0].startsWith('# ') && sections.length > 1) {
        // Skip document top title
        continue;
      }
      let title: string | undefined;
      let bodyLines = lines;
      if (lines[0].startsWith('## ')) {
        title = lines[0].slice(3).trim();
        bodyLines = lines.slice(1);
      }
      const body = bodyLines
        .filter((l) => !/^_Type:.*_$/.test(l.trim()))
        .join('\n')
        .replace(/^```[a-zA-Z0-9_-]*\n([\s\S]*?)\n```$/m, '$1')
        .trim();
      const mdLink = body.match(/^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/);
      if (mdLink) {
        items.push({
          title: title ?? mdLink[1],
          content: mdLink[2],
          url: mdLink[2],
          type: 'link',
        });
      } else if (body) {
        const detected = detectContent(body, title);
        items.push({
          title: detected.title,
          content: detected.content,
          url: detected.url,
          type: detected.type,
          tags: detected.tags,
        });
      }
    }
    if (items.length > 0) {
      return { folders: [], items };
    }
  }

  // 5. Plain TXT (split by === header === blocks or non-empty lines/blocks)
  if (trimmed.includes('=== ')) {
    const blocks = trimmed.split(/\n(?==== )/);
    const items: ParsedImportResult['items'] = [];
    for (const b of blocks) {
      const lines = b.trim().split('\n');
      const headerMatch = lines[0].match(/^===\s*(.+?)\s*===$/);
      const title = headerMatch ? headerMatch[1] : undefined;
      const body = lines
        .slice(headerMatch ? 1 : 0)
        .filter((l) => !/^(LINK|NOTE|CODE|SNIPPET)\s*\|/.test(l) && !/^URL:\s*https?:\/\//.test(l))
        .join('\n')
        .trim();
      if (body) {
        const detected = detectContent(body, title);
        items.push({
          title: detected.title,
          content: detected.content,
          url: detected.url,
          type: detected.type,
          tags: detected.tags,
        });
      }
    }
    if (items.length > 0) return { folders: [], items };
  }

  const lines = trimmed
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  return {
    folders: [],
    items: lines.map((line) => {
      const detected = detectContent(line);
      return {
        title: detected.title,
        content: detected.content,
        url: detected.url,
        type: detected.type,
        tags: detected.tags,
      };
    }),
  };
}
