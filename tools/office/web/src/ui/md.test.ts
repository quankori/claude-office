import { describe, expect, it } from 'vitest';
import { inlineText, parseInline, parseMarkdown, splitRow, type Block } from './md';

describe('parseMarkdown', () => {
  it('reads headings, paragraphs, rules and skips HTML comments', () => {
    const blocks = parseMarkdown('<!-- note\nhidden -->\n# Plan ABC-1\n\nStatus: WAITING_APPROVAL\nTicket: x\n\n---\n## 1. Summary');
    expect(blocks.map((b) => b.t)).toEqual(['heading', 'para', 'hr', 'heading']);
    expect(blocks[0]).toMatchObject({ level: 1 });
    expect(inlineText((blocks[1] as Extract<Block, { t: 'para' }>).c)).toBe('Status: WAITING_APPROVAL\nTicket: x');
  });

  it('reads tables with alignment, inline code holding pipes, and escaped pipes', () => {
    const md = '| Repo | File | Change |\n|---|:---:|--:|\n| api | `a|b.go` | x \\| y |\n| web | `c.ts` |\n\nafter';
    const [table, para] = parseMarkdown(md);
    expect(table.t).toBe('table');
    if (table.t !== 'table') return;
    expect(table.align).toEqual([null, 'center', 'right']);
    expect(table.rows).toHaveLength(2);
    expect(table.rows[0][1]).toEqual([{ t: 'code', v: 'a|b.go' }]);
    expect(inlineText(table.rows[0][2])).toBe('x | y');
    expect(table.rows[1][2]).toEqual([]);
    expect(para.t).toBe('para');
  });

  it('reads nested lists, ordered lists and task items', () => {
    const md = '- one\n  - nested **bold**\n- [x] done\n- [ ] todo\n\n3. three\n4. four';
    const [ul, ol] = parseMarkdown(md);
    if (ul.t !== 'list' || ol.t !== 'list') throw new Error('lists expected');
    expect(ul.items).toHaveLength(3);
    expect(ul.items[0].blocks.map((b) => b.t)).toEqual(['para', 'list']);
    expect(ul.items[1].task).toBe(true);
    expect(ul.items[2].task).toBe(false);
    expect(ol).toMatchObject({ ordered: true, start: 3 });
    expect(ol.items).toHaveLength(2);
  });

  it('keeps fenced code verbatim', () => {
    const [code] = parseMarkdown('```go\nfunc a() {\n\t| not a table |\n}\n```');
    expect(code).toEqual({ t: 'code', lang: 'go', v: 'func a() {\n\t| not a table |\n}' });
  });

  it('reads quotes', () => {
    const [q] = parseMarkdown('> **Note**\n> second line');
    expect(q.t).toBe('quote');
  });
});

describe('parseInline', () => {
  it('reads emphasis but not snake_case', () => {
    expect(parseInline('**Files** and *x* and snake_case_name')).toEqual([
      { t: 'strong', c: [{ t: 'text', v: 'Files' }] },
      { t: 'text', v: ' and ' },
      { t: 'em', c: [{ t: 'text', v: 'x' }] },
      { t: 'text', v: ' and snake_case_name' },
    ]);
  });

  it('turns only http(s)/mailto URLs into links', () => {
    expect(parseInline('[MR](https://gitlab.example.com/a/-/merge_requests/1)')).toEqual([
      { t: 'link', href: 'https://gitlab.example.com/a/-/merge_requests/1', c: [{ t: 'text', v: 'MR' }] },
    ]);
    expect(parseInline('[click](javascript:alert(1))')).toEqual([{ t: 'text', v: 'click' }]);
    expect(parseInline('see https://x.io/a.')).toEqual([
      { t: 'text', v: 'see ' },
      { t: 'link', href: 'https://x.io/a', c: [{ t: 'text', v: 'https://x.io/a' }] },
      { t: 'text', v: '.' },
    ]);
  });

  it('keeps raw HTML as text', () => {
    expect(inlineText(parseInline('<img src=x onerror=alert(1)>'))).toBe('<img src=x onerror=alert(1)>');
    expect(parseInline('a<br>b')).toEqual([{ t: 'text', v: 'a' }, { t: 'br' }, { t: 'text', v: 'b' }]);
  });
});

describe('splitRow', () => {
  it('splits on pipes outside code', () => {
    expect(splitRow('| a | `b|c` | d |')).toEqual(['a', '`b|c`', 'd']);
  });
});
