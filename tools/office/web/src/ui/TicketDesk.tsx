// One ticket in full: its documents rendered (plan, review, test report, summary, Jira comment), the code it
// changed, and the log of the runs started from the dashboard, with the next steps at the bottom.
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { fetchTicketDoc } from '../api/client';
import { planStatusText, useT, type TextKey } from '../i18n';
import { ticketKeys, useTickets } from '../queries/tickets';
import { activeRun, useOfficeStore } from '../store/office';
import type { TicketInfo } from '../types';
import { TAB_DOCS, useDesk, type DeskTab } from './desk';
import { DiffView } from './DiffView';
import { Icon } from './icons';
import { Markdown } from './Markdown';
import { RunLog } from './RunLog';
import { formatTokens } from './format';
import { isTask } from './steps';
import { TicketActions, useStartRun } from './TicketBar';
import { UsageView } from './UsageView';

const TABS: { id: DeskTab; label: TextKey }[] = [
  { id: 'ticket', label: 'tabTicket' },
  { id: 'plan', label: 'tabPlan' },
  { id: 'code', label: 'tabCode' },
  { id: 'tests', label: 'tabTests' },
  { id: 'review', label: 'tabReview' },
  { id: 'result', label: 'tabResult' },
  { id: 'log', label: 'tabLog' },
  { id: 'tokens', label: 'tabTokens' },
];

// A local task has no Jira behind it: its "ticket" is the description, its "Jira comment" the result report.
const TASK_DOC_LABEL: Record<string, TextKey> = { ticket: 'doc_task', 'jira-comment': 'doc_task-report' };

function docLabel(ticketKey: string, name: string): TextKey {
  return (isTask(ticketKey) && TASK_DOC_LABEL[name]) || (`doc_${name}` as TextKey);
}

function Doc({ ticketKey, name, title }: { ticketKey: string; name: string; title: boolean }) {
  const t = useT();
  const q = useQuery({
    queryKey: ticketKeys.doc(ticketKey, name),
    queryFn: ({ signal }) => fetchTicketDoc(ticketKey, name, signal),
    staleTime: 0,
  });
  return (
    <section className="doc">
      {title && <h3 className="doc-title">{t(docLabel(ticketKey, name))}</h3>}
      {q.isPending && <p className="muted pad">{t('loading')}</p>}
      {q.isError && <p className="muted pad">{t('noDoc')}</p>}
      {q.data && <Markdown text={q.data.markdown} />}
    </section>
  );
}

function ApproveWithNotes({ ticketKey }: { ticketKey: string }) {
  const t = useT();
  const runner = useOfficeStore((s) => s.runner);
  const busy = useOfficeStore((s) => activeRun(s.runs) !== undefined);
  const [notes, setNotes] = useState('');
  const { start, error, pending } = useStartRun();
  return (
    <div className="notes-box">
      <textarea value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={t('notesPlaceholder')} rows={2} />
      <button
        type="button"
        className="btn"
        disabled={!runner.enabled || busy || pending || !notes.trim()}
        onClick={() => void start('approve', ticketKey, notes).then((ok) => ok && setNotes(''))}
      >
        {t('approveWithNotes')}
      </button>
      {error && <p className="error tiny">{error}</p>}
    </div>
  );
}

function tabsFor(info: TicketInfo | undefined, hasRuns: boolean): DeskTab[] {
  const docs = new Set(info?.docs ?? []);
  return TABS.map((x) => x.id).filter((id) => {
    if (id === 'log') return hasRuns || !info;
    if (id === 'tokens') return (info?.tokens ?? 0) > 0;
    if (id === 'code') return docs.has('state');
    return TAB_DOCS[id].some((d) => docs.has(d));
  });
}

export function TicketDesk() {
  const t = useT();
  const key = useDesk((s) => s.key);
  const tab = useDesk((s) => s.tab);
  const runId = useDesk((s) => s.runId);
  const setTab = useDesk((s) => s.setTab);
  const close = useDesk((s) => s.close);
  const tickets = useTickets();
  const hasRuns = useOfficeStore((s) => key !== null && s.runs.some((r) => r.ticketKey === key));
  const running = useOfficeStore((s) => key !== null && s.runs.some((r) => r.ticketKey === key && r.status === 'running'));

  useEffect(() => {
    if (!key) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, close]);

  if (!key) return null;
  const info = tickets.data?.tickets.find((x) => x.key === key);
  const tabs = tabsFor(info, hasRuns);
  const current = tabs.includes(tab) ? tab : (tabs[0] ?? 'log');
  const docs = TAB_DOCS[current].filter((d) => info?.docs.includes(d));

  return (
    <div className="modal-back" role="dialog" aria-modal="true" onClick={close}>
      <div className="modal desk" onClick={(e) => e.stopPropagation()}>
        <header>
          <Icon name={isTask(key) ? 'edit' : 'jira'} size={18} />
          <strong className="desk-key">{key}</strong>
          {info?.title && (
            <span className="desk-title" title={info.title}>
              {info.title}
            </span>
          )}
          {info?.status && <span className={`tag-status st-${info.status}`}>{planStatusText(t, info.status)}</span>}
          {(info?.tokens ?? 0) > 0 && (
            <button type="button" className="token-chip" onClick={() => setTab('tokens')} title={t('tokensTitle')}>
              {t('tokensShort', { n: formatTokens(info!.tokens) })}
            </button>
          )}
          {running && (
            <span className="run-state rs-running">
              <span className="spinner" /> {t('runStatus_running')}
            </span>
          )}
          <button type="button" className="icon-btn" onClick={close} aria-label={t('close')}>
            <Icon name="close" />
          </button>
        </header>
        <nav className="desk-tabs" role="tablist">
          {tabs.map((id) => (
            <button key={id} type="button" role="tab" aria-selected={id === current} className={id === current ? 'on' : ''} onClick={() => setTab(id)}>
              {t(id === 'ticket' && isTask(key) ? 'tabTask' : TABS.find((x) => x.id === id)!.label)}
              {id === 'log' && running && <span className="dot-live" />}
            </button>
          ))}
        </nav>
        <div className={`desk-body tab-${current}`}>
          {current === 'log' && <RunLog ticketKey={key} runId={runId} />}
          {current === 'code' && <DiffView ticketKey={key} />}
          {current === 'tokens' && <UsageView ticketKey={key} />}
          {current !== 'log' && current !== 'code' && current !== 'tokens' && docs.map((d) => <Doc key={d} ticketKey={key} name={d} title={docs.length > 1} />)}
          {current === 'code' && info?.docs.includes('state') && (
            <details className="state-doc">
              <summary>{t('doc_state')}</summary>
              <Doc ticketKey={key} name="state" title={false} />
            </details>
          )}
        </div>
        {info?.open && (
          <footer>
            {current === 'plan' && info.status === 'WAITING_APPROVAL' ? <ApproveWithNotes ticketKey={key} /> : <span />}
            <TicketActions ticket={info} workspace={tickets.data?.workspace ?? ''} />
          </footer>
        )}
      </div>
    </div>
  );
}
