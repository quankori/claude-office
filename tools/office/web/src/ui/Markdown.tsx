// Renders ui/md.ts trees as React elements (text is always escaped by React; no raw HTML).
import { memo, useMemo, type ReactNode } from 'react';
import { parseMarkdown, type Block, type Inline } from './md';

function inline(nodes: Inline[], key = ''): ReactNode[] {
  return nodes.map((n, i) => {
    const k = `${key}${i}`;
    switch (n.t) {
      case 'text':
        return n.v;
      case 'code':
        return <code key={k}>{n.v}</code>;
      case 'strong':
        return <strong key={k}>{inline(n.c, k)}</strong>;
      case 'em':
        return <em key={k}>{inline(n.c, k)}</em>;
      case 'del':
        return <del key={k}>{inline(n.c, k)}</del>;
      case 'link':
        return (
          <a key={k} href={n.href} target="_blank" rel="noreferrer noopener">
            {inline(n.c, k)}
          </a>
        );
      case 'br':
        return <br key={k} />;
    }
  });
}

/** Colors status words that matter in plans and reports. */
function statusClass(nodes: Inline[]): string {
  const text = nodes.map((n) => (n.t === 'text' || n.t === 'code' ? n.v : '')).join('');
  if (/^(PASS|APPROVE|APPROVED|DONE|OK)\b/.test(text.trim())) return 'md-ok';
  if (/^(FAIL|BLOCK|BLOCKER|REGRESSION|IMPL_BUG)\b/.test(text.trim())) return 'md-bad';
  if (/^(APPROVE_WITH_CHANGES|MAJOR|WAITING_APPROVAL|FLAKY|ENV|SKIP)\b/.test(text.trim())) return 'md-warn';
  return '';
}

function block(b: Block, key: string): ReactNode {
  switch (b.t) {
    case 'heading': {
      const H = `h${Math.min(b.level + 1, 6)}` as 'h2';
      return <H key={key}>{inline(b.c)}</H>;
    }
    case 'para':
      return <p key={key}>{inline(b.c)}</p>;
    case 'code':
      return (
        <pre key={key} className="md-code" data-lang={b.lang || undefined}>
          <code>{b.v}</code>
        </pre>
      );
    case 'hr':
      return <hr key={key} />;
    case 'quote':
      return <blockquote key={key}>{b.blocks.map((c, i) => block(c, `${key}.${i}`))}</blockquote>;
    case 'list': {
      const items = b.items.map((it, i) => (
        <li key={i} className={it.task === null ? undefined : 'task'}>
          {it.task !== null && <input type="checkbox" checked={it.task} readOnly tabIndex={-1} />}
          {it.blocks.map((c, j) => block(c, `${key}.${i}.${j}`))}
        </li>
      ));
      return b.ordered ? (
        <ol key={key} start={b.start}>
          {items}
        </ol>
      ) : (
        <ul key={key}>{items}</ul>
      );
    }
    case 'table':
      return (
        <div key={key} className="md-table">
          <table>
            <thead>
              <tr>
                {b.head.map((c, i) => (
                  <th key={i} style={{ textAlign: b.align[i] ?? undefined }}>
                    {inline(c)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((row, r) => (
                <tr key={r}>
                  {row.map((c, i) => (
                    <td key={i} className={statusClass(c) || undefined} style={{ textAlign: b.align[i] ?? undefined }}>
                      {inline(c)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
  }
}

export const Markdown = memo(function Markdown({ text, className = '' }: { text: string; className?: string }) {
  const blocks = useMemo(() => parseMarkdown(text), [text]);
  return <div className={`md ${className}`}>{blocks.map((b, i) => block(b, String(i)))}</div>;
});
