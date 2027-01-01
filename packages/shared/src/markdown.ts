/** Nova-flavoured markdown parser shared by the web client and tests. */

export type InlineNode =
  | { type: 'text'; text: string }
  | { type: 'strong'; children: InlineNode[] }
  | { type: 'em'; children: InlineNode[] }
  | { type: 'u'; children: InlineNode[] }
  | { type: 's'; children: InlineNode[] }
  | { type: 'spoiler'; children: InlineNode[] }
  | { type: 'code'; text: string }
  | { type: 'link'; url: string; children: InlineNode[] }
  | { type: 'autoLink'; url: string }
  | { type: 'mention'; kind: 'user' | 'role' | 'channel'; id: string }
  | { type: 'everyone'; kind: '@everyone' | '@here' }
  | { type: 'emoji'; name: string; id: string | null; animated: boolean }
  | { type: 'timestamp'; unix: number; style: string }
  | { type: 'command'; name: string }
  | { type: 'br' };

export type BlockNode =
  | { type: 'paragraph'; children: InlineNode[] }
  | { type: 'codeBlock'; lang: string | null; code: string }
  | { type: 'quote'; children: BlockNode[] }
  | { type: 'heading'; level: number; children: InlineNode[] }
  | { type: 'list'; ordered: boolean; items: InlineNode[][] };

export interface ParseOptions {
  /** Restrict mentions/everyone (e.g. for users without MENTION_EVERYONE). */
  allowEveryone?: boolean;
  allowMentions?: boolean;
  /** Render masked links as links (true) or show raw text. */
  allowLinks?: boolean;
}

const INLINE_SPECIAL = /[\\*_~`|>\[\]()<@#:\n]/;

function isEscapable(ch: string): boolean {
  return /[\\`*_{}[\]()#+\-.!~|>:"'<@]/.test(ch);
}

/** Parse a timestamp token contents like "1700000000:R". */
function timestampFromInner(inner: string): InlineNode {
  const [unixStr, style] = inner.split(':');
  const unix = Number(unixStr);
  if (!Number.isFinite(unix)) return { type: 'text', text: `<t:${inner}>` };
  return { type: 'timestamp', unix, style: style || 'f' };
}

export function parseInline(src: string, opts: ParseOptions = {}, depth = 0): InlineNode[] {
  const nodes: InlineNode[] = [];
  let buf = '';
  const flush = () => {
    if (buf) {
      nodes.push({ type: 'text', text: buf });
      buf = '';
    }
  };
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];

    // Newline
    if (ch === '\n') {
      flush();
      nodes.push({ type: 'br' });
      i++;
      continue;
    }

    // Escape
    if (ch === '\\' && i + 1 < n && isEscapable(src[i + 1]) && src[i + 1] !== '\n') {
      buf += src[i + 1];
      i += 2;
      continue;
    }

    // Inline code
    if (ch === '`') {
      let ticks = 0;
      while (src[i + ticks] === '`') ticks++;
      const fence = '`'.repeat(ticks);
      const end = src.indexOf(fence, i + ticks);
      if (end !== -1) {
        flush();
        nodes.push({ type: 'code', text: src.slice(i + ticks, end).replace(/^ | $/g, '') });
        i = end + ticks;
        continue;
      }
    }

    // Spoiler
    if (ch === '|' && src[i + 1] === '|' && depth < 6) {
      const end = findClosing(src, i + 2, '||');
      if (end !== -1) {
        flush();
        nodes.push({ type: 'spoiler', children: parseInline(src.slice(i + 2, end), opts, depth + 1) });
        i = end + 2;
        continue;
      }
    }

    // Bold ** only. __ is underline in Nova (see below).
    if (ch === '*' && src[i + 1] === '*' && src[i + 2] && src[i + 2] !== ' ' && depth < 6) {
      const end = findClosing(src, i + 2, '**');
      if (end !== -1 && end > i + 2) {
        flush();
        nodes.push({ type: 'strong', children: parseInline(src.slice(i + 2, end), opts, depth + 1) });
        i = end + 2;
        continue;
      }
    }

    // Underline __text__
    if (ch === '_' && src[i + 1] === '_' && src[i + 2] && src[i + 2] !== ' ' && depth < 6) {
      const end = findClosing(src, i + 2, '__');
      if (end !== -1 && end > i + 2) {
        flush();
        nodes.push({ type: 'u', children: parseInline(src.slice(i + 2, end), opts, depth + 1) });
        i = end + 2;
        continue;
      }
    }

    // Strikethrough
    if (ch === '~' && src[i + 1] === '~' && depth < 6) {
      const end = findClosing(src, i + 2, '~~');
      if (end !== -1) {
        flush();
        nodes.push({ type: 's', children: parseInline(src.slice(i + 2, end), opts, depth + 1) });
        i = end + 2;
        continue;
      }
    }

    // Italic * or _ (single)
    if ((ch === '*' || ch === '_') && depth < 6) {
      if (ch === '_' && src[i + 1] === '_') {
        // underline __text__
        const end = src.indexOf('__', i + 2);
        if (end !== -1) {
          flush();
          nodes.push({ type: 'u', children: parseInline(src.slice(i + 2, end), opts, depth + 1) });
          i = end + 2;
          continue;
        }
      }
      const prev = i > 0 ? src[i - 1] : ' ';
      const isWordBoundary = /\s|[([{"'.,;:!?]/.test(prev);
      if (isWordBoundary && src[i + 1] && src[i + 1] !== ' ' && src[i + 1] !== ch) {
        const end = findItalicClosing(src, i + 1, ch);
        if (end !== -1) {
          flush();
          nodes.push({ type: 'em', children: parseInline(src.slice(i + 1, end), opts, depth + 1) });
          i = end + 1;
          continue;
        }
      }
    }

    // Masked link [text](url) or autolink <url>
    if (ch === '[' && depth < 6) {
      const close = src.indexOf('](', i + 1);
      if (close !== -1) {
        const urlEnd = src.indexOf(')', close + 2);
        if (urlEnd !== -1) {
          const label = src.slice(i + 1, close);
          const url = src.slice(close + 2, urlEnd).trim();
          if (/^(https?:\/\/|mailto:|nova:\/\/)/i.test(url) || url.startsWith('/')) {
            flush();
            nodes.push({ type: 'link', url, children: parseInline(label, opts, depth + 1) });
            i = urlEnd + 1;
            continue;
          }
        }
      }
    }
    if (ch === '<' && depth < 6) {
      const end = src.indexOf('>', i + 1);
      if (end !== -1) {
        const inner = src.slice(i + 1, end);
        if (/^https?:\/\/[^\s<>]+$/i.test(inner)) {
          flush();
          nodes.push({ type: 'autoLink', url: inner });
          i = end + 1;
          continue;
        }
        if (/^t:\d+(?::[tTdDfFR])?$/.test(inner)) {
          flush();
          nodes.push(timestampFromInner(inner.slice(2)));
          i = end + 1;
          continue;
        }
        if (/^a?:[a-zA-Z0-9_~]{2,32}:\d{5,25}$/.test(inner)) {
          // custom emoji <:name:id> / <a:name:id>
          flush();
          const animated = inner.startsWith('a:');
          const parts = inner.slice(animated ? 2 : 1).split(':');
          nodes.push({ type: 'emoji', name: parts[0], id: parts[1], animated });
          i = end + 1;
          continue;
        }
        if (/^[@#][!&]?\d{5,25}$/.test(inner)) {
          flush();
          const raw = inner;
          if (raw.startsWith('@&')) nodes.push({ type: 'mention', kind: 'role', id: raw.slice(2) });
          else if (raw.startsWith('@!')) nodes.push({ type: 'mention', kind: 'user', id: raw.slice(2) });
          else if (raw.startsWith('@')) nodes.push({ type: 'mention', kind: 'user', id: raw.slice(1) });
          else if (raw.startsWith('#')) nodes.push({ type: 'mention', kind: 'channel', id: raw.slice(1) });
          i = end + 1;
          continue;
        }
        // Named mentions such as <#general> or <@alice> (resolved by name at render time)
        if (/^[#@][!&]?[A-Za-z0-9_.-]{1,64}$/.test(inner)) {
          flush();
          if (inner.startsWith('#') && !inner.startsWith('#!') && !inner.startsWith('#&')) nodes.push({ type: 'mention', kind: 'channel', id: inner.slice(1) });
          else if (inner.startsWith('@&')) nodes.push({ type: 'mention', kind: 'role', id: inner.slice(2) });
          else if (inner.startsWith('@!')) nodes.push({ type: 'mention', kind: 'user', id: inner.slice(2) });
          else if (inner.startsWith('@')) nodes.push({ type: 'mention', kind: 'user', id: inner.slice(1) });
          else {
            nodes.push({ type: 'text', text: `<${inner}>` });
          }
          i = end + 1;
          continue;
        }
      }
    }

    // @everyone / @here
    if (ch === '@') {
      const ev = /^@(everyone|here)\b/.exec(src.slice(i));
      if (ev) {
        flush();
        nodes.push({ type: 'everyone', kind: `@${ev[1]}` as '@everyone' | '@here' });
        i += ev[0].length;
        continue;
      }
      const roleMention = /^<@&(\d+)>/.exec(src.slice(i));
      if (roleMention) {
        flush();
        nodes.push({ type: 'mention', kind: 'role', id: roleMention[1] });
        i += roleMention[0].length;
        continue;
      }
      // @username typed text stays text unless resolved by the renderer
      const nameMatch = /^@([a-zA-Z0-9_.]{2,32})/.exec(src.slice(i));
      if (nameMatch && opts.allowMentions !== false) {
        flush();
        nodes.push({ type: 'text', text: `@${nameMatch[1]}` });
        i += nameMatch[0].length;
        continue;
      }
    }

    // Channel mention typed #name
    if (ch === '#') {
      const m = /^#([a-z0-9-_]{1,100})/.exec(src.slice(i));
      if (m) {
        flush();
        nodes.push({ type: 'text', text: `#${m[1]}` });
        i += m[0].length;
        continue;
      }
    }

    // Slash command at start
    if (ch === '/' && i === 0) {
      const m = /^\/([a-zA-Z][\w-]*)/.exec(src);
      if (m) {
        flush();
        nodes.push({ type: 'command', name: m[1].toLowerCase() });
        i += m[0].length;
        continue;
      }
    }

    // Autolink http(s)://
    if ((ch === 'h' || ch === 'w') && (src.startsWith('http://', i) || src.startsWith('https://', i) || src.startsWith('www.', i))) {
      const prev = i > 0 ? src[i - 1] : ' ';
      if (i === 0 || /\s|[(]/.test(prev)) {
        let j = i;
        while (j < n && !/\s/.test(src[j])) j++;
        let url = src.slice(i, j);
        // strip trailing punctuation
        url = url.replace(/[).,;:!?'"]+$/, '');
        if (/^www\./i.test(url)) url = 'https://' + url;
        flush();
        nodes.push({ type: 'autoLink', url });
        i += url.length + (src.slice(i, j).length - src.slice(i, j).replace(/[).,;:!?'"]+$/, '').length);
        continue;
      }
    }

    // Unicode emoji shortcode :name:
    if (ch === ':') {
      const m = /^:([a-zA-Z0-9_+-]{2,32}):/.exec(src.slice(i));
      if (m) {
        flush();
        nodes.push({ type: 'emoji', name: m[1], id: null, animated: false });
        i += m[0].length;
        continue;
      }
    }

    buf += ch;
    i++;
  }
  flush();
  return nodes;
}

function findClosing(src: string, from: number, marker: string): number {
  let idx = src.indexOf(marker, from);
  while (idx !== -1) {
    if (idx > from && src[idx - 1] !== ' ') return idx;
    idx = src.indexOf(marker, idx + 1);
  }
  return -1;
}

function findItalicClosing(src: string, from: number, marker: string): number {
  let idx = src.indexOf(marker, from);
  while (idx !== -1) {
    const prev = src[idx - 1];
    const next = src[idx + 1];
    if (prev !== ' ' && prev !== marker && next !== marker) {
      // must be followed by whitespace/punctuation/end
      if (next === undefined || /[\s.,!?;:)\]}'"]/.test(next)) return idx;
    }
    idx = src.indexOf(marker, idx + 1);
  }
  return -1;
}

export function parseMarkdown(src: string, opts: ParseOptions = {}): BlockNode[] {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const blocks: BlockNode[] = [];
  let i = 0;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) {
      const text = para.join('\n');
      if (text.trim()) blocks.push({ type: 'paragraph', children: parseInline(text, opts) });
      para = [];
    }
  };

  while (i < lines.length) {
    const line = lines[i];

    // Fenced code block
    const fence = /^(`{3,}|~{3,})\s*([^\s`]*)\s*$/.exec(line);
    if (fence) {
      flushPara();
      const marker = fence[1][0];
      const len = fence[1].length;
      const lang = fence[2] || null;
      const code: string[] = [];
      i++;
      while (i < lines.length) {
        const close = new RegExp(`^${marker}{${len},}\\s*$`).exec(lines[i]);
        if (close) break;
        code.push(lines[i]);
        i++;
      }
      i++; // skip closing fence
      blocks.push({ type: 'codeBlock', lang, code: code.join('\n') });
      continue;
    }

    // Blockquote
    if (/^>\s?/.test(line)) {
      flushPara();
      const quoteLines: string[] = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^>\s?/, ''));
        i++;
      }
      // >>> multiline quote
      blocks.push({ type: 'quote', children: parseMarkdown(quoteLines.join('\n'), opts) });
      continue;
    }
    if (line.startsWith('>>> ')) {
      flushPara();
      const rest = [line.slice(4), ...lines.slice(i + 1)].join('\n');
      blocks.push({ type: 'quote', children: parseMarkdown(rest, opts) });
      i = lines.length;
      continue;
    }

    // Heading (# ## ###)
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      flushPara();
      blocks.push({ type: 'heading', level: heading[1].length, children: parseInline(heading[2], opts) });
      i++;
      continue;
    }

    // Lists
    const listMatch = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(line);
    if (listMatch) {
      flushPara();
      const ordered = /\d/.test(listMatch[2]);
      const items: InlineNode[][] = [];
      // include previous paragraph as first item if the list starts immediately (Nova behaviour)
      while (i < lines.length) {
        const m = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        items.push(parseInline(m[3], opts));
        i++;
      }
      blocks.push({ type: 'list', ordered, items });
      continue;
    }

    if (line.trim() === '') {
      flushPara();
      i++;
      continue;
    }

    para.push(line);
    i++;
  }
  flushPara();
  return blocks;
}

/** Extract structured mentions from raw message content. */
export function extractMentions(content: string): {
  users: string[];
  roles: string[];
  channels: string[];
  everyone: boolean;
} {
  const users = new Set<string>();
  const roles = new Set<string>();
  const channels = new Set<string>();
  let everyone = false;
  if (/<@!?\d+>/.test(content)) {
    for (const m of content.matchAll(/<@!?(\d+)>/g)) users.add(m[1]);
  }
  for (const m of content.matchAll(/<@&(\d+)>/g)) roles.add(m[1]);
  for (const m of content.matchAll(/<#(\d+)>/g)) channels.add(m[1]);
  if (/@everyone|@here/.test(content)) everyone = true;
  return { users: [...users], roles: [...roles], channels: [...channels], everyone };
}

/** Format a Nova timestamp node for display. */
export function formatTimestamp(unix: number, style: string, locale = 'en-US'): string {
  const d = new Date(unix * 1000);
  const now = Date.now();
  const diffSec = Math.round((d.getTime() - now) / 1000);
  const abs = Math.abs(diffSec);
  const rtf = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  if (style === 'R') {
    if (abs < 60) return rtf.format(diffSec, 'second');
    if (abs < 3600) return rtf.format(Math.round(diffSec / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diffSec / 3600), 'hour');
    if (abs < 86400 * 30) return rtf.format(Math.round(diffSec / 86400), 'day');
    if (abs < 86400 * 365) return rtf.format(Math.round(diffSec / 86400 / 30), 'month');
    return rtf.format(Math.round(diffSec / 86400 / 365), 'year');
  }
  switch (style) {
    case 't':
      return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
    case 'T':
      return d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', second: '2-digit' });
    case 'd':
      return d.toLocaleDateString(locale, { year: 'numeric', month: '2-digit', day: '2-digit' });
    case 'D':
      return d.toLocaleDateString(locale, { year: 'numeric', month: 'long', day: 'numeric' });
    case 'F':
      return d.toLocaleString(locale, { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    default:
      return d.toLocaleString(locale, { year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
}
