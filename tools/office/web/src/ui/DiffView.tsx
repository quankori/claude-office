// What a ticket changed, per repo: a file list with +/− counts, and the hunks with old/new line numbers like git.
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { fetchTicketDiff } from '../api/client';
import { useT } from '../i18n';
import { ticketKeys } from '../queries/tickets';
import type { RepoDiff } from '../types';
import { parseDiff, type DiffFile } from './diff';
import { Icon } from './icons';

const PAGE = 1500;
const STATUS_LETTER: Record<DiffFile['status'], string> = { added: 'A', deleted: 'D', modified: 'M', renamed: 'R' };

function FileDiff({ file }: { file: DiffFile }) {
  const t = useT();
  const [limit, setLimit] = useState(PAGE);
  let shown = 0;
  const total = file.hunks.reduce((n, h) => n + h.lines.length + 1, 0);
  return (
    <section className="diff-file" id={`diff-${file.path}`}>
      <header>
        <span className={`fstat st-${file.status}`}>{STATUS_LETTER[file.status]}</span>
        <strong className="mono">{file.oldPath ? `${file.oldPath} → ${file.path}` : file.path}</strong>
        <span className="adds">+{file.additions}</span>
        <span className="dels">−{file.deletions}</span>
      </header>
      {file.binary ? (
        <p className="muted pad">{t('binaryFile')}</p>
      ) : file.hunks.length === 0 ? (
        <p className="muted pad">{t('noTextDiff')}</p>
      ) : (
        <table className="diff-table">
          <tbody>
            {file.hunks.map((h, hi) => {
              if (shown >= limit) return null;
              shown++;
              const rows = h.lines.slice(0, Math.max(0, limit - shown));
              shown += rows.length;
              return [
                <tr key={`h${hi}`} className="hunk">
                  <td colSpan={3} className="mono">
                    {h.header}
                  </td>
                </tr>,
                ...rows.map((l, li) => (
                  <tr key={`${hi}.${li}`} className={`dl ${l.kind}`}>
                    <td className="ln">{l.old ?? ''}</td>
                    <td className="ln">{l.new ?? ''}</td>
                    <td className="code">
                      <span className="sign">{l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : l.kind === 'note' ? '\\' : ' '}</span>
                      {l.text}
                    </td>
                  </tr>
                )),
              ];
            })}
          </tbody>
        </table>
      )}
      {total > limit && (
        <button type="button" className="more" onClick={() => setLimit(limit + PAGE * 2)}>
          {t('showMore', { n: Math.min(total - limit, PAGE * 2) })}
        </button>
      )}
    </section>
  );
}

function RepoView({ repo }: { repo: RepoDiff }) {
  const t = useT();
  const files = useMemo(() => parseDiff(repo.patch), [repo.patch]);
  const [selected, setSelected] = useState<string | null>(null);
  const adds = files.reduce((n, f) => n + f.additions, 0);
  const dels = files.reduce((n, f) => n + f.deletions, 0);
  const shown = selected ? files.filter((f) => f.path === selected) : files;
  return (
    <div className="diff-repo">
      <header className="diff-repo-head">
        <Icon name="home" size={15} />
        <strong className="mono">{repo.repo}</strong>
        <span className="muted">
          {repo.branch} ← {repo.base.slice(0, 8)} ·{' '}
          {repo.live ? t('diffLive', { branch: repo.branch }) : t('diffCommitted', { branch: repo.branch, current: repo.current })}
        </span>
        <span className="adds">+{adds}</span>
        <span className="dels">−{dels}</span>
      </header>
      {repo.error && <p className="error pad">{repo.error}</p>}
      {repo.truncated && <p className="notice error">{t('diffTruncated')}</p>}
      {!repo.error && files.length === 0 && <p className="muted pad">{t('noDiff')}</p>}
      {files.length > 0 && (
        <div className="diff-body">
          <nav className="diff-files">
            <button type="button" className={selected === null ? 'on' : ''} onClick={() => setSelected(null)}>
              <span>{t('allFiles')}</span>
              <span className="muted">{t('filesCount', { n: files.length })}</span>
            </button>
            {files.map((f) => (
              <button key={f.path} type="button" className={selected === f.path ? 'on' : ''} onClick={() => setSelected(f.path)} title={f.path}>
                <span className={`fstat st-${f.status}`}>{STATUS_LETTER[f.status]}</span>
                <span className="fname mono">
                  {f.path.split('/').pop()}
                  <small>{f.path.includes('/') ? f.path.slice(0, f.path.lastIndexOf('/')) : ''}</small>
                </span>
                <span className="adds">+{f.additions}</span>
                <span className="dels">−{f.deletions}</span>
              </button>
            ))}
          </nav>
          <div className="diff-main">
            {shown.map((f) => (
              <FileDiff key={f.path} file={f} />
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function DiffView({ ticketKey }: { ticketKey: string }) {
  const t = useT();
  const q = useQuery({ queryKey: ticketKeys.diff(ticketKey), queryFn: ({ signal }) => fetchTicketDiff(ticketKey, signal), staleTime: 0 });
  return (
    <div className="diff-view">
      <div className="doc-tools">
        <button type="button" className="btn small" onClick={() => void q.refetch()} disabled={q.isFetching}>
          {q.isFetching ? t('loading') : t('refresh')}
        </button>
      </div>
      {q.isPending && <p className="muted pad">{t('loading')}</p>}
      {q.isError && <p className="muted pad">{String(q.error.message).replace(/^.*HTTP 404$/, t('noDiff'))}</p>}
      {q.data?.repos.length === 0 && <p className="muted pad">{t('noDiff')}</p>}
      {q.data?.repos.map((r) => (
        <RepoView key={r.repo} repo={r} />
      ))}
    </div>
  );
}
