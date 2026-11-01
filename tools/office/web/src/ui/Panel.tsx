import { useEffect, useMemo, useState } from 'react';
import { paletteFor, roleLabel, stateLabel } from '../office/palette';
import { useHistory, useSessionsHistory } from '../queries/history';
import { isStale, useOfficeStore, useRoomAgents } from '../store/office';
import type { OfficeEvent } from '../types';
import { useNow } from '../useHeldValue';
import { eventKind, formatDuration, formatTime, shortId, type EventKind } from './format';

export function AgentList() {
  const sessionId = useOfficeStore((s) => s.selectedSessionId);
  const selected = useOfficeStore((s) => s.selectedAgentKey);
  const select = useOfficeStore((s) => s.selectAgent);
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const staleAfterMs = useOfficeStore((s) => s.staleAfterMs);
  const agents = useRoomAgents(sessionId);
  const now = useNow(1000);

  return (
    <section className="card">
      <h2>
        People in this room <span className="muted">({agents.length})</span>
      </h2>
      {agents.length === 0 ? (
        <p className="muted">Nobody yet.</p>
      ) : (
        <ul className="agents">
          {agents.map((a) => (
            <li key={a.key}>
              <button
                type="button"
                className={[
                  'agent',
                  a.key === selected && 'selected',
                  isStale(a, now, clockOffsetMs, staleAfterMs) && 'stale',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => select(a.key === selected ? null : a.key)}
              >
                <span className="dot" style={{ background: paletteFor(a.role).shirt }} />
                <span className="agent-main">
                  <span className="agent-head">
                    <strong>{roleLabel(a.role)}</strong>
                    <span className={`state state-${a.state}${a.attention ? ' attention' : ''}`}>
                      {stateLabel(a.state)}
                    </span>
                    <span className="muted">{formatDuration(now + clockOffsetMs - Date.parse(a.stateSince))}</span>
                  </span>
                  {(a.tool || a.target) && (
                    <span className="agent-detail" title={a.target}>
                      {a.tool && <code>{a.tool}</code>} {a.target}
                    </span>
                  )}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function AgentHistory() {
  const agentKey = useOfficeStore((s) => s.selectedAgentKey);
  const agent = useOfficeStore((s) => (s.selectedAgentKey ? s.agents[s.selectedAgentKey] : undefined));
  const select = useOfficeStore((s) => s.selectAgent);
  const history = useHistory({ agent: agentKey ?? undefined }, agentKey !== null);

  if (!agentKey || !agent) return null;
  const items = history.data?.pages.flatMap((p) => p.items) ?? [];
  return (
    <section className="card detail">
      <h2>
        History: {roleLabel(agent.role)}
        <button type="button" className="link" onClick={() => select(null)}>
          Close
        </button>
      </h2>
      <HistoryBody
        pending={history.isPending}
        error={history.isError}
        items={items}
        showRole={false}
        hasMore={history.hasNextPage}
        loadingMore={history.isFetchingNextPage}
        onMore={() => void history.fetchNextPage()}
      />
    </section>
  );
}

export function Timeline() {
  const selectedSession = useOfficeStore((s) => s.selectedSessionId);
  const [sessionFilter, setSessionFilter] = useState('room'); // room | all | <session id>
  const [agentFilter, setAgentFilter] = useState('');
  const [kind, setKind] = useState<EventKind>('all');
  const sessions = useSessionsHistory();

  const session =
    sessionFilter === 'room' ? (selectedSession ?? undefined) : sessionFilter === 'all' ? undefined : sessionFilter;
  const agents = useRoomAgents(session ?? null);
  useEffect(() => setAgentFilter(''), [session]);

  const history = useHistory({ session, agent: agentFilter || undefined });
  const items = useMemo(
    () => (history.data?.pages.flatMap((p) => p.items) ?? []).filter((e) => kind === 'all' || eventKind(e.hook) === kind),
    [history.data, kind],
  );

  return (
    <section className="card timeline">
      <h2>Timeline</h2>
      <div className="filters">
        <select value={sessionFilter} onChange={(e) => setSessionFilter(e.target.value)} aria-label="Filter by session">
          <option value="room">Current room</option>
          <option value="all">All sessions</option>
          {(sessions.data ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.project} · {s.ticketKey ?? '—'} · #{shortId(s.id)}
            </option>
          ))}
        </select>
        <select
          value={agentFilter}
          onChange={(e) => setAgentFilter(e.target.value)}
          disabled={!session}
          aria-label="Filter by agent"
        >
          <option value="">All agents</option>
          {agents.map((a) => (
            <option key={a.key} value={a.key}>
              {roleLabel(a.role)} #{shortId(a.agentId ?? 'main')}
            </option>
          ))}
        </select>
        <select value={kind} onChange={(e) => setKind(e.target.value as EventKind)} aria-label="Filter by event kind">
          <option value="all">All kinds</option>
          <option value="tool">Tool</option>
          <option value="attention">Needs you</option>
          <option value="lifecycle">Lifecycle</option>
        </select>
      </div>
      <HistoryBody
        pending={history.isPending}
        error={history.isError}
        items={items}
        showRole
        hasMore={history.hasNextPage}
        loadingMore={history.isFetchingNextPage}
        onMore={() => void history.fetchNextPage()}
      />
    </section>
  );
}

interface HistoryBodyProps {
  pending: boolean;
  error: boolean;
  items: OfficeEvent[];
  showRole: boolean;
  hasMore: boolean;
  loadingMore: boolean;
  onMore: () => void;
}

function HistoryBody({ pending, error, items, showRole, hasMore, loadingMore, onMore }: HistoryBodyProps) {
  if (pending) return <p className="muted">Loading…</p>;
  if (error) return <p className="error">Could not load history (is the backend down?).</p>;
  return (
    <>
      {items.length === 0 ? <p className="muted">No events.</p> : <EventList items={items} showRole={showRole} />}
      {hasMore && (
        <button type="button" className="link" disabled={loadingMore} onClick={onMore}>
          {loadingMore ? 'Loading…' : 'Load more'}
        </button>
      )}
    </>
  );
}

function EventList({ items, showRole }: { items: OfficeEvent[]; showRole: boolean }) {
  return (
    <ol className="events">
      {items.map((e) => (
        <li key={e.seq} className={`ev kind-${eventKind(e.hook)}${e.attention ? ' attention' : ''}`}>
          <span className="time">{formatTime(e.ts)}</span>
          {showRole && (
            <span className="role" style={{ color: paletteFor(e.role).shirt }}>
              {roleLabel(e.role)}
            </span>
          )}
          <span className="hook">{e.hook}</span>
          {e.state && <span className={`state state-${e.state}`}>{stateLabel(e.state)}</span>}
          {e.tool && <code>{e.tool}</code>}
          {e.target && (
            <span className="target" title={e.target}>
              {e.target}
            </span>
          )}
        </li>
      ))}
    </ol>
  );
}
