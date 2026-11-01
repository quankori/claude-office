// What Claude said and did in the runs started from the dashboard for one ticket, its permission prompts, and a
// box to answer it (a reply resumes the same session), so a ticket can be followed without the editor.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { fetchRunLog, replyRun, stopRun } from '../api/client';
import { useT, type TextKey } from '../i18n';
import { useOfficeStore } from '../store/office';
import type { RunLogLine, RunView } from '../types';
import { useNow } from '../useHeldValue';
import { PermissionCard } from './Approvals';
import { formatDuration, formatTime } from './format';
import { Icon } from './icons';
import { Markdown } from './Markdown';
import { ConfirmButton, useStartRun } from './TicketBar';

const EMPTY: RunLogLine[] = [];

function Line({ l }: { l: RunLogLine }) {
  const t = useT();
  switch (l.kind) {
    case 'user':
      return (
        <li className="rl rl-user">
          <span className="who">{t('you')}</span>
          <span className="bubble">{l.text}</span>
        </li>
      );
    case 'text':
      return (
        <li className="rl rl-text">
          <Markdown text={l.text} />
        </li>
      );
    case 'tool':
      return (
        <li className="rl rl-tool mono" title={formatTime(l.ts)}>
          <Icon name="command" size={12} /> {l.text}
        </li>
      );
    case 'result':
      return (
        <li className="rl rl-result">
          <span className="rl-title">
            <Icon name="prompt" size={14} /> {t('resultTitle')}
          </span>
          <Markdown text={l.text} />
        </li>
      );
    case 'error':
      return (
        <li className="rl rl-error">
          <span className="rl-title">{t('runStatus_failed')}</span>
          <Markdown text={l.text} />
        </li>
      );
    default:
      return <li className="rl rl-info muted">{l.text}</li>;
  }
}

function Reply({ run }: { run: RunView }) {
  const t = useT();
  const runner = useOfficeStore((s) => s.runner);
  const busy = useOfficeStore((s) => s.runs.some((r) => r.status === 'running'));
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    setPending(true);
    setError(null);
    try {
      await replyRun(run.id, text);
      setText('');
    } catch (err) {
      setError(t('failed', { msg: err instanceof Error ? err.message : String(err) }));
    } finally {
      setPending(false);
    }
  };
  return (
    <form className="reply" onSubmit={(e) => void send(e)}>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t('replyPlaceholder')}
        rows={2}
        disabled={!runner.enabled || busy || pending}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void send(e);
        }}
      />
      <button type="submit" className="btn ok" disabled={!runner.enabled || busy || pending || !text.trim()}>
        {t('send')}
      </button>
      {error && <p className="error tiny">{error}</p>}
    </form>
  );
}

export function RunLog({ ticketKey, runId }: { ticketKey: string; runId: string | null }) {
  const t = useT();
  const runs = useOfficeStore((s) => s.runs);
  const mine = runs.filter((r) => r.ticketKey === ticketKey).sort((a, b) => b.startedAt.localeCompare(a.startedAt));
  const [picked, setPicked] = useState<string | null>(runId);
  const run = mine.find((r) => r.id === picked) ?? mine[0];
  const lines = useOfficeStore((s) => (run ? s.runLogs[run.id] : undefined) ?? EMPTY);
  const appendRunLog = useOfficeStore((s) => s.appendRunLog);
  const perms = useOfficeStore(useShallow((s) => s.permissions.filter((p) => run !== undefined && p.runId === run.id)));
  const now = useNow(1000);
  const list = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const { start } = useStartRun();

  useEffect(() => setPicked(runId), [runId]);
  const log = useQuery({
    queryKey: ['run-log', run?.id],
    queryFn: ({ signal }) => fetchRunLog(run!.id, signal),
    enabled: run !== undefined,
    staleTime: Infinity,
  });
  useEffect(() => {
    if (log.data && run) appendRunLog(run.id, log.data.lines ?? [], true);
  }, [log.data, run, appendRunLog]);

  useLayoutEffect(() => {
    const el = list.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines.length, perms.length]);

  if (!run) {
    return (
      <div className="run-log empty">
        <p className="muted pad">{t('noRuns')}</p>
        <button type="button" className="btn" onClick={() => void start('ticket', ticketKey)}>
          {t('actReplan')}
        </button>
      </div>
    );
  }

  const ended = run.endedAt ? Date.parse(run.endedAt) : now;
  return (
    <div className="run-log">
      <div className="run-picker">
        {mine.map((r) => (
          <button key={r.id} type="button" className={`run-pill rs-${r.status} ${r.id === run.id ? 'on' : ''}`} onClick={() => setPicked(r.id)}>
            /{r.command} · {formatTime(r.startedAt)} · {t(`runStatus_${r.status}` as TextKey)}
          </button>
        ))}
      </div>
      <div className="run-meta muted">
        <span className={`run-state rs-${run.status}`}>{t(`runStatus_${run.status}` as TextKey)}</span>
        <span className="mono">{formatDuration(ended - Date.parse(run.startedAt))}</span>
        {run.costUsd > 0 && <span className="mono">${run.costUsd.toFixed(2)}</span>}
        {run.status === 'running' && (
          <ConfirmButton className="btn small no" question={`${t('stop')}?`} onConfirm={() => void stopRun(run.id)}>
            {t('stop')}
          </ConfirmButton>
        )}
      </div>
      <div
        className="run-lines"
        ref={list}
        onScroll={(e) => {
          const el = e.currentTarget;
          stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
        }}
      >
        <ol>
          {lines.map((l) => (
            <Line key={l.seq} l={l} />
          ))}
        </ol>
        {run.status === 'running' && lines.length > 0 && (
          <p className="typing muted">
            <span className="spinner" /> {t('logEmpty')}
          </p>
        )}
        {lines.length === 0 && <p className="muted pad">{log.isPending ? t('loading') : t('logEmpty')}</p>}
        {perms.length > 0 && (
          <ul className="approvals inline">
            {perms.map((p) => (
              <PermissionCard key={p.id} p={p} />
            ))}
          </ul>
        )}
      </div>
      {run.status !== 'running' && <Reply run={run} />}
    </div>
  );
}
