import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { fetchHistory } from '../api/client';
import { useView } from '../farm/view';
import { paletteFor, roleLabel, stateLabel } from '../office/palette';
import { historyKeys, useHistory } from '../queries/history';
import { useOfficeStore } from '../store/office';
import type { OfficeEvent } from '../types';
import { useNow } from '../useHeldValue';
import { activityKind, activityText, formatDuration, formatTime, type ActivityKind } from './format';
import { Icon, type IconName } from './icons';
import { agentActivity } from './SessionsPanel';
import { Approvals } from './Approvals';
import { useLang, useT, type TextKey } from '../i18n';

type Filter = 'all' | 'attention' | 'command' | 'edit' | 'read' | 'web';

const FILTERS: { id: Filter; label: TextKey; icon: IconName }[] = [
  { id: 'all', label: 'all', icon: 'list' },
  { id: 'attention', label: 'filterNeedsYou', icon: 'attention' },
  { id: 'command', label: 'commands', icon: 'command' },
  { id: 'edit', label: 'edits', icon: 'edit' },
  { id: 'read', label: 'reads', icon: 'read' },
  { id: 'web', label: 'web', icon: 'web' },
];

function matches(filter: Filter, kind: ActivityKind): boolean {
  if (filter === 'all') return true;
  if (filter === 'web') return kind === 'web' || kind === 'jira' || kind === 'db';
  return kind === filter;
}

/** Counts over the latest 500 events of every session. */
function useStats() {
  const recent = useQuery({
    queryKey: [...historyKeys.all, 'recent'],
    queryFn: ({ signal }) => fetchHistory({ limit: 500 }, signal),
  });
  return useMemo(() => {
    const c = { read: 0, edit: 0, command: 0, attention: 0 };
    for (const e of recent.data?.items ?? []) {
      if (e.hook !== 'PreToolUse' && e.hook !== 'PermissionRequest' && e.hook !== 'Notification') continue;
      const k = activityKind(e);
      if (k === 'read' || k === 'edit' || k === 'command' || k === 'attention') c[k]++;
    }
    return c;
  }, [recent.data]);
}

function CowCard() {
  const agent = useOfficeStore((s) => (s.selectedAgentKey ? s.agents[s.selectedAgentKey] : undefined));
  const session = useOfficeStore((s) => (agent ? s.sessions[agent.sessionId] : undefined));
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const select = useOfficeStore((s) => s.selectAgent);
  const history = useHistory({ agent: agent?.key }, agent !== undefined);
  const now = useNow(1000);
  const t = useT();
  const lang = useLang();
  if (!agent) return null;
  const items = (history.data?.pages.flatMap((p) => p.items) ?? []).filter((e) => e.hook !== 'PostToolUse').slice(0, 8);
  return (
    <section className="cow-card">
      <header>
        <span className="role-dot" style={{ background: agent.role === 'lead' ? '#d64545' : paletteFor(agent.role).shirt }} />
        <div>
          <strong>{roleLabel(agent.role, lang)}</strong>
          <span className="muted">{session?.ticketKey ?? t('noTicket')}</span>
        </div>
        <button type="button" className="icon-btn" onClick={() => select(null)} aria-label={t('close')}>
          <Icon name="close" />
        </button>
      </header>
      <p className={`now ${agent.attention ? 'warn' : ''}`}>
        <span className="pill">{stateLabel(agent.state, lang)}</span>
        <span className="mono muted">{formatDuration(now + clockOffsetMs - Date.parse(agent.stateSince))}</span>
      </p>
      <p className="now-text">{agentActivity(agent, lang)}</p>
      <ol className="mini-feed">
        {items.map((e) => (
          <li key={e.seq}>
            <span className="mono muted">{formatTime(e.ts)}</span>
            <Icon name={activityKind(e)} size={13} />
            <span title={e.target}>{activityText(e, lang)}</span>
          </li>
        ))}
        {history.isPending && <li className="muted">{t('loading')}</li>}
      </ol>
    </section>
  );
}

function FeedCard({ e, ticket, onPick }: { e: OfficeEvent; ticket?: string; onPick: (e: OfficeEvent) => void }) {
  const lang = useLang();
  const t = useT();
  const kind = activityKind(e);
  return (
    <li className={`feed-card k-${kind}${e.attention ? ' attention' : ''}`}>
      <button type="button" onClick={() => onPick(e)}>
        <span className="feed-head">
          <span className="role-dot" style={{ background: e.role === 'lead' ? '#d64545' : paletteFor(e.role).shirt }} />
          <strong>{ticket ?? e.ticketKey ?? t('noTicket')}</strong>
          <span className="role-chip">{roleLabel(e.role, lang)}</span>
          <span className="mono muted time">{formatTime(e.ts)}</span>
        </span>
        <span className="feed-body">
          <span className={`kind-icon k-${kind}`}>
            <Icon name={kind} size={15} />
          </span>
          <span className="feed-text" title={e.target}>
            {activityText(e, lang)}
          </span>
        </span>
      </button>
    </li>
  );
}

export function ActivityPanel() {
  const sessions = useOfficeStore((s) => s.sessions);
  const selectedSessionId = useOfficeStore((s) => s.selectedSessionId);
  const selectSession = useOfficeStore((s) => s.selectSession);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const connection = useOfficeStore((s) => s.connection);
  const ask = useView((s) => s.ask);
  const [filter, setFilter] = useState<Filter>('all');
  const [scope, setScope] = useState<'farm' | 'barn'>('farm');
  const stats = useStats();
  const t = useT();
  const open = Object.values(sessions).filter((s) => !s.ended).length;

  const history = useHistory({ session: scope === 'barn' ? (selectedSessionId ?? undefined) : undefined });
  const items = useMemo(
    () =>
      (history.data?.pages.flatMap((p) => p.items) ?? [])
        .filter((e) => e.hook !== 'PostToolUse')
        .filter((e) => matches(filter, activityKind(e))),
    [history.data, filter],
  );

  // Tickets of sessions that left the farm (cleared or purged) still name their events.
  const ticketOf = useMemo(() => {
    const m = new Map<string, string>();
    for (const e of history.data?.pages.flatMap((p) => p.items) ?? []) if (e.ticketKey && !m.has(e.sessionId)) m.set(e.sessionId, e.ticketKey);
    return m;
  }, [history.data]);

  const pick = (e: OfficeEvent) => {
    if (!sessions[e.sessionId]) return;
    selectSession(e.sessionId);
    selectAgent(e.agentKey);
    ask({ kind: 'focus', sessionId: e.sessionId });
  };

  return (
    <aside className="side right">
      <header className="side-head">
        <h2>{t('activity')}</h2>
        <span className={`live conn-${connection}`}>{connection === 'live' ? t('live') : t('paused')}</span>
      </header>
      <Approvals />
      <div className="tiles">
        <div className="tile">
          <Icon name="home" />
          <b>{open}</b>
          <span>{t('barnsOpen')}</span>
        </div>
        <div className="tile">
          <Icon name="read" />
          <b>{stats.read}</b>
          <span>{t('reads')}</span>
        </div>
        <div className="tile">
          <Icon name="edit" />
          <b>{stats.edit}</b>
          <span>{t('edits')}</span>
        </div>
        <div className="tile">
          <Icon name="command" />
          <b>{stats.command}</b>
          <span>{t('commands')}</span>
        </div>
        <div className={`tile ${stats.attention ? 'warn' : ''}`}>
          <Icon name="bell" />
          <b>{stats.attention}</b>
          <span>{t('askedYou')}</span>
        </div>
      </div>
      <p className="muted tiny">{t('countsNote')}</p>
      <CowCard />
      <div className="seg">
        <button type="button" className={scope === 'farm' ? 'on' : ''} onClick={() => setScope('farm')}>
          {t('wholeFarm')}
        </button>
        <button
          type="button"
          className={scope === 'barn' ? 'on' : ''}
          onClick={() => setScope('barn')}
          disabled={!selectedSessionId}
        >
          {t('thisBarn')}
        </button>
      </div>
      <div className="chips">
        {FILTERS.map((f) => (
          <button key={f.id} type="button" className={`chip ${filter === f.id ? 'on' : ''}`} onClick={() => setFilter(f.id)}>
            <Icon name={f.icon} size={13} />
            {t(f.label)}
          </button>
        ))}
      </div>
      <div className="side-scroll">
        {history.isPending && <p className="muted pad">{t('loading')}</p>}
        {history.isError && <p className="error pad">{t('historyError')}</p>}
        {!history.isPending && items.length === 0 && <p className="muted pad">{t('nothing')}</p>}
        <ol className="feed">
          {items.map((e) => (
            <FeedCard key={e.seq} e={e} ticket={sessions[e.sessionId]?.ticketKey ?? ticketOf.get(e.sessionId)} onPick={pick} />
          ))}
        </ol>
        {history.hasNextPage && (
          <button type="button" className="more" disabled={history.isFetchingNextPage} onClick={() => void history.fetchNextPage()}>
            {history.isFetchingNextPage ? t('loading') : t('loadMore')}
          </button>
        )}
      </div>
    </aside>
  );
}
