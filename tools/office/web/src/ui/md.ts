// A small GitHub-flavored Markdown parser for the ticket documents (plans, reviews, reports): headings, paragraphs,
// nested lists and task lists, tables, fenced code, quotes, rules, and inline code/bold/italic/strike/links.
// It returns a tree that ui/Markdown.tsx renders as React elements: raw HTML is never interpreted.

export type Inline =
  | { t: 'text'; v: string }
  | { t: 'code'; v: string }
  | { t: 'strong' | 'em' | 'del'; c: Inline[] }
  | { t: 'link'; href: string; c: Inline[] }
  | { t: 'br' };

export type Align = 'left' | 'center' | 'right' | null;

export interface ListItem {
  task: boolean | null; // null = not a task item
  blocks: Block[];
}

export type Block =
  | { t: 'heading'; level: number; c: Inline[] }
  | { t: 'para'; c: Inline[] }
  | { t: 'code'; lang: string; v: string }
  | { t: 'list'; ordered: boolean; start: number; items: ListItem[] }
  | { t: 'quote'; blocks: Block[] }
  | { t: 'table'; align: Align[]; head: Inline[][]; rows: Inline[][][] }
  | { t: 'hr' };

const FENCE = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)/;
const HEADING = /^ {0,3}(#{1,6})(?:\s+(.*?))?\s*#*\s*$/;
const HR = /^ {0,3}([-*_])(?:\s*\1){2,}\s*$/;
const QUOTE = /^ {0,3}>\s?/;
const BULLET = /^(\s*)([-*+]|\d{1,9}[.)])(\s+|$)(.*)$/;
const TABLE_SEP = /^\s*\|?\s*:?-+:?\s*(\|\s*:?-+:?\s*)*\|?\s*$/;

function indentOf(line: string): number {
  let n = 0;
  for (const ch of line) {
    if (ch === ' ') n++;
    else if (ch === '\t') n += 4 - (n % 4);
    else break;
  }
  return n;
}

/** Removes up to n columns of leading indentation. */
function dedent(line: string, n: number): string {
  let col = 0;
  let i = 0;
  while (i < line.length && col < n && (line[i] === ' ' || line[i] === '\t')) {
    col += line[i] === '\t' ? 4 - (col % 4) : 1;
    i++;
  }
  return line.slice(i);
}

/** Splits a table row on | outside code spans and escapes. */
export function splitRow(line: string): string[] {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  const cells: string[] = [];
  let cur = '';
  let tick = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (ch === '\\' && s[i + 1] === '|') {
      cur += '|';
      i++;
    } else if (ch === '`') {
      tick = !tick;
      cur += ch;
    } else if (ch === '|' && !tick) {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

function startsBlock(line: string, next: string | undefined): boolean {
  return (
    FENCE.test(line) ||
    HEADING.test(line) ||
    HR.test(line) ||
    QUOTE.test(line) ||
    BULLET.test(line) ||
    line.trimStart().startsWith('<!--') ||
    (line.includes('|') && next !== undefined && TABLE_SEP.test(next) && next.includes('-'))
  );
}

export function parseMarkdown(text: string): Block[] {
  return parseBlocks(text.replace(/\r\n?/g, '\n').split('\n'));
}

function parseBlocks(lines: string[]): Block[] {
  const out: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === '') {
      i++;
      continue;
    }
    const fence = FENCE.exec(line);
    if (fence) {
      const mark = fence[1];
      const body: string[] = [];
      const pad = indentOf(line);
      i++;
      while (i < lines.length && !(lines[i].trim().startsWith(mark[0].repeat(mark.length)) && lines[i].trim().replace(/[`~]/g, '') === '')) {
        body.push(dedent(lines[i], pad));
        i++;
      }
      i++;
      out.push({ t: 'code', lang: fence[2] ?? '', v: body.join('\n') });
      continue;
    }
    if (line.trimStart().startsWith('<!--')) {
      while (i < lines.length && !lines[i].includes('-->')) i++;
      i++;
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      out.push({ t: 'heading', level: heading[1].length, c: parseInline(heading[2] ?? '') });
      i++;
      continue;
    }
    if (HR.test(line)) {
      out.push({ t: 'hr' });
      i++;
      continue;
    }
    if (line.includes('|') && i + 1 < lines.length && TABLE_SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map<Align>((c) =>
        c.startsWith(':') && c.endsWith(':') ? 'center' : c.endsWith(':') ? 'right' : c.startsWith(':') ? 'left' : null,
      );
      i += 2;
      const rows: Inline[][][] = [];
      while (i < lines.length && lines[i].trim() !== '' && lines[i].includes('|')) {
        const cells = splitRow(lines[i]);
        rows.push(head.map((_, k) => parseInline(cells[k] ?? '')));
        i++;
      }
      out.push({ t: 'table', align, head: head.map(parseInline), rows });
      continue;
    }
    if (QUOTE.test(line)) {
      const body: string[] = [];
      while (i < lines.length && lines[i].trim() !== '' && (QUOTE.test(lines[i]) || body.length > 0)) {
        if (!QUOTE.test(lines[i]) && startsBlock(lines[i], lines[i + 1])) break;
        body.push(lines[i].replace(QUOTE, ''));
        i++;
      }
      out.push({ t: 'quote', blocks: parseBlocks(body) });
      continue;
    }
    const bullet = BULLET.exec(line);
    if (bullet) {
      const [list, next] = parseList(lines, i);
      out.push(list);
      i = next;
      continue;
    }
    const para: string[] = [];
    while (i < lines.length && lines[i].trim() !== '' && (para.length === 0 || !startsBlock(lines[i], lines[i + 1]))) {
      para.push(lines[i]);
      i++;
    }
    out.push({ t: 'para', c: parseInline(para.map((l) => l.trim()).join('\n')) });
  }
  return out;
}

function parseList(lines: string[], from: number): [Block, number] {
  const first = BULLET.exec(lines[from])!;
  const base = indentOf(first[1]);
  const ordered = /\d/.test(first[2]);
  const items: ListItem[] = [];
  let i = from;
  while (i < lines.length) {
    const m = BULLET.exec(lines[i]);
    if (!m || indentOf(m[1]) !== base || /\d/.test(m[2]) !== ordered) break;
    const contentIndent = base + m[2].length + Math.max(1, Math.min(m[3].length, 4));
    const body = [m[4]];
    i++;
    while (i < lines.length) {
      const l = lines[i];
      if (l.trim() === '') {
        // A blank line continues the item only when indented content follows.
        let j = i + 1;
        while (j < lines.length && lines[j].trim() === '') j++;
        if (j < lines.length && indentOf(lines[j]) >= contentIndent) {
          for (; i < j; i++) body.push('');
          continue;
        }
        break;
      }
      const ind = indentOf(l);
      if (ind < contentIndent && BULLET.test(l) && ind <= base) break;
      if (ind < contentIndent && startsBlock(l, lines[i + 1]) && !BULLET.test(l)) break;
      body.push(ind >= contentIndent ? dedent(l, contentIndent) : l.trimStart());
      i++;
    }
    let task: boolean | null = null;
    const tm = /^\[([ xX])\]\s+/.exec(body[0]);
    if (tm) {
      task = tm[1] !== ' ';
      body[0] = body[0].slice(tm[0].length);
    }
    items.push({ task, blocks: parseBlocks(body) });
    // Skip blank lines between items of the same list.
    let j = i;
    while (j < lines.length && lines[j].trim() === '') j++;
    const again = j < lines.length ? BULLET.exec(lines[j]) : null;
    if (again && indentOf(again[1]) === base && /\d/.test(again[2]) === ordered) i = j;
  }
  return [{ t: 'list', ordered, start: ordered ? parseInt(first[2], 10) : 1, items }, i];
}

const SAFE_URL = /^(https?:\/\/|mailto:)/i;

/** Parses inline Markdown. Links keep their text; only http(s) and mailto URLs become links. */
export function parseInline(src: string): Inline[] {
  const out: Inline[] = [];
  let text = '';
  const flush = () => {
    if (text) out.push({ t: 'text', v: text });
    text = '';
  };
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    if (ch === '\\' && i + 1 < src.length && /[\\`*_{}[\]()#+\-.!|~<>]/.test(src[i + 1])) {
      text += src[i + 1];
      i += 2;
      continue;
    }
    if (ch === '\n') {
      flush();
      out.push({ t: 'br' });
      i++;
      continue;
    }
    if (ch === '`') {
      let n = 1;
      while (src[i + n] === '`') n++;
      const ticks = '`'.repeat(n);
      const end = src.indexOf(ticks, i + n);
      if (end > 0) {
        flush();
        out.push({ t: 'code', v: src.slice(i + n, end).replace(/^ (.*) $/, '$1') });
        i = end + n;
        continue;
      }
      text += ticks;
      i += n;
      continue;
    }
    if (/^<br\s*\/?>/i.test(src.slice(i, i + 6))) {
      flush();
      out.push({ t: 'br' });
      i = src.indexOf('>', i) + 1;
      continue;
    }
    if (ch === '[') {
      const close = findClose(src, i);
      if (close > 0 && src[close + 1] === '(') {
        let end = -1;
        for (let k = close + 2, depth = 1; k < src.length; k++) {
          if (src[k] === '(') depth++;
          else if (src[k] === ')' && --depth === 0) {
            end = k;
            break;
          }
        }
        if (end > 0) {
          const href = src.slice(close + 2, end).trim().split(/\s+/)[0] ?? '';
          const inner = parseInline(src.slice(i + 1, close));
          flush();
          if (SAFE_URL.test(href)) out.push({ t: 'link', href, c: inner });
          else out.push(...inner);
          i = end + 1;
          continue;
        }
      }
    }
    if ((ch === 'h' || ch === 'H') && /^https?:\/\//i.test(src.slice(i, i + 8)) && (i === 0 || /[\s(]/.test(src[i - 1]))) {
      const m = /^https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"]/i.exec(src.slice(i));
      if (m) {
        flush();
        out.push({ t: 'link', href: m[0], c: [{ t: 'text', v: m[0] }] });
        i += m[0].length;
        continue;
      }
    }
    if (ch === '~' && src[i + 1] === '~') {
      const end = src.indexOf('~~', i + 2);
      if (end > i + 2) {
        flush();
        out.push({ t: 'del', c: parseInline(src.slice(i + 2, end)) });
        i = end + 2;
        continue;
      }
    }
    if (ch === '*' || ch === '_') {
      const double = src[i + 1] === ch;
      const mark = double ? ch + ch : ch;
      const prev = src[i - 1] ?? ' ';
      const next = src[i + mark.length] ?? ' ';
      // "_" inside a word (snake_case) is not emphasis; neither is a mark followed by a space.
      const canOpen = next.trim() !== '' && (ch === '*' || !/[A-Za-z0-9]/.test(prev));
      if (canOpen) {
        const end = findEmphasisEnd(src, i + mark.length, mark);
        if (end > 0) {
          flush();
          out.push({ t: double ? 'strong' : 'em', c: parseInline(src.slice(i + mark.length, end)) });
          i = end + mark.length;
          continue;
        }
      }
    }
    text += ch;
    i++;
  }
  flush();
  return out;
}

function findClose(src: string, open: number): number {
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '\\') i++;
    else if (src[i] === '[') depth++;
    else if (src[i] === ']' && --depth === 0) return i;
  }
  return -1;
}

function findEmphasisEnd(src: string, from: number, mark: string): number {
  for (let i = from; i < src.length; i++) {
    if (src[i] === '\\') {
      i++;
      continue;
    }
    if (src[i] === '`') {
      const end = src.indexOf('`', i + 1);
      if (end < 0) return -1;
      i = end;
      continue;
    }
    if (src.startsWith(mark, i) && src[i - 1]?.trim() && (mark.length === 2 || src[i + 1] !== mark[0])) {
      const after = src[i + mark.length] ?? ' ';
      if (mark[0] === '_' && /[A-Za-z0-9]/.test(after)) continue;
      return i;
    }
  }
  return -1;
}

/** Plain text of inline nodes (for titles and tests). */
export function inlineText(nodes: Inline[]): string {
  return nodes
    .map((n) => (n.t === 'text' || n.t === 'code' ? n.v : n.t === 'br' ? '\n' : inlineText(n.c)))
    .join('');
}
