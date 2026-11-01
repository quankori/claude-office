import { useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { dismissSessions, stopRun } from '../api/client';
import { useBanners } from '../alerts';
import { useView, type Lang } from '../farm/view';
import { useLang, useT } from '../i18n';
import { roleLabel, stateLabel } from '../office/palette';
import { byFirstSeen, fireReason, isStale, latestRun, newestByTicket, sessionPlanStatus, useOfficeStore } from '../store/office';
import type { AgentState, AgentView, RunView, SessionView } from '../types';
import { useNow } from '../useHeldValue';
import { activityKind, activityText, formatDuration } from './format';
import { CowFace, Icon } from './icons';
import { ConfirmButton } from './TicketBar';

export type SessionStatus = 'attention' | 'working' | 'idle' | 'ended';

const BUSY: AgentState[] = ['thinking', 'reading', 'typing', 'terminal', 'jira', 'db', 'delegating', 'working', 'arriving'];
const ORDER: Record<SessionStatus, number> = { attention: 0, working: 1, idle: 2, ended: 3 };
const SPOTS: Record<SessionStatus, string> = { attention: '#c0392b', working: '#2b2724', idle: '#8c5a39', ended: '#6b6f78' };

export function agentActivity(a: AgentView, lang: Lang = 'en'): string {
  if (a.attention) return activityText({ hook: 'PermissionRequest', tool: a.tool, target: a.target }, lang);
  if (a.tool) return activityText({ hook: 'PreToolUse', tool: a.tool, target: a.target }, lang);
  return stateLabel(a.state, lang);
}

interface Row {
  session: SessionView;
  title: string;
  agents: AgentView[];
  status: SessionStatus;
  busy: number;
  fire: string;
  shipped: boolean;
  run?: RunView;
  running: boolean;
  finished: boolean; // can go with "clear finished"
}

export function SessionsPanel() {
  const sessions = useOfficeStore(useShallow((s) => Object.values(s.sessions)));
  const agents = useOfficeStore(useShallow((s) => Object.values(s.agents)));
  const plans = useOfficeStore((s) => s.plans);
  const runs = useOfficeStore((s) => s.runs);
  const selectedId = useOfficeStore((s) => s.selectedSessionId);
  const selectedAgent = useOfficeStore((s) => s.selectedAgentKey);
  const selectSession = useOfficeStore((s) => s.selectSession);
  const selectAgent = useOfficeStore((s) => s.selectAgent);
  const connection = useOfficeStore((s) => s.connection);
  const clockOffsetMs = useOfficeStore((s) => s.clockOffsetMs);
  const staleAfterMs = useOfficeStore((s) => s.staleAfterMs);
  const dismissBanners = useBanners((s) => s.dismissSession);
  const ask = useView((s) => s.ask);
  const allBarns = useView((s) => s.allBarns);
  const t = useT();
  const lang = useLang();
  const now = useNow(1000);
  const [query, setQuery] = useState('');
  const [error, setError] = useState<string | null>(null);

  const rows = useMemo<Row[]>(() => {
    const bySession = new Map<string, AgentView[]>();
    for (const a of agents) bySession.set(a.sessionId, [...(bySession.get(a.sessionId) ?? []), a]);
    const newest = newestByTicket(sessions);
    return sessions
      .map((session) => {
        const list = (bySession.get(session.id) ?? []).sort(byFirstSeen);
        const live = list.filter((a) => a.state !== 'ended' && !isStale(a, now, clockOffsetMs, staleAfterMs));
        const busy = live.filter((a) => BUSY.includes(a.state)).length;
        let status: SessionStatus = 'idle';
        if (session.ended) status = 'ended';
        else if (list.some((a) => a.attention)) status = 'attention';
        else if (busy > 0) status = 'working';
        const run = latestRun(runs, session.id);
        const plan = sessionPlanStatus(session, plans);
        const running = run?.status === 'running';
        const quiet = live.length === 0 || now + clockOffsetMs - Date.parse(session.lastSeen) > staleAfterMs;
        return {
          session,
          title: session.ticketKey ?? run?.ticketKey ?? t('noTicket'),
          agents: list,
          status,
          busy: list.length ? busy / list.length : 0,
          fire: fireReason(session, runs, plans),
          shipped: plan === 'DONE' && newest.get(session.ticketKey ?? '') === session.id,
          run,
          running,
          finished: !running && status !== 'attention' && (session.ended || plan === 'DONE' || plan === 'DROPPED' || quiet),
        };
      })
      .sort(
        (a, b) =>
          Number(b.fire !== '') - Number(a.fire !== '') ||
          ORDER[a.status] - ORDER[b.status] ||
          Date.parse(b.session.lastSeen) - Date.parse(a.session.lastSeen),
      );
  }, [sessions, agents, runs, plans, now, clockOffsetMs, staleAfterMs, t]);

  const counts = { working: 0, attention: 0, idle: 0 };
  for (const r of rows) {
    if (r.status === 'working') counts.working++;
    else if (r.status === 'attention') counts.attention++;
    else counts.idle++;
  }
  const helpers = agents.filter((a) => a.role !== 'lead' && a.state !== 'ended').length;
  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter((r) => `${r.title} ${r.session.project} ${r.session.cwd}`.toLowerCase().includes(q)) : rows;
  const open = shown.filter((r) => r.status !== 'ended');
  const ended = shown.filter((r) => r.status === 'ended');
  const finished = rows.filter((r) => r.finished);

  const pick = (id: string) => {
    selectSession(id);
    ask({ kind: 'focus', sessionId: id });
  };

  const clear = async (ids: string[]) => {
    setError(null);
    try {
      await dismissSessions(ids);
      ids.forEach(dismissBanners);
    } catch (e) {
      setError(t('failed', { msg: e instanceof Error ? e.message : String(e) }));
    }
  };

  const card = (r: Row) => {
    const lead = r.agents.find((a) => a.role === 'lead');
    const subs = r.agents.filter((a) => a.role !== 'lead' && a.state !== 'ended');
    const kind = lead ? activityKind({ hook: lead.attention ? 'PermissionRequest' : 'PreToolUse', tool: lead.tool }) : 'lifecycle';
    return (
      <li
        key={r.session.id}
        className={[
          'session',
          `st-${r.status}`,
          r.fire && 'on-fire',
          r.shipped && 'is-shipped',
          r.session.id === selectedId && 'selected',
          !allBarns && r.session.id !== selectedId && 'hidden-barn',
        ]
          .filter(Boolean)
          .join(' ')}
        title={!allBarns && r.session.id !== selectedId ? t('hiddenBarn') : undefined}
      >
        <button type="button" className="session-main" onClick={() => pick(r.session.id)}>
          <span className="avatar">
            <CowFace size={34} spot={SPOTS[r.status]} />
            <span className={`avatar-dot ${r.status}`} />
          </span>
          <span className="session-body">
            <span className="session-head">
              <strong>{r.title}</strong>
              {r.fire && <span className="badge fire">🔥 {t('onFire')}</span>}
              {r.shipped && <span className="badge done">🚚 {t('shipped')}</span>}
            </span>
            <span className="session-act">
              <Icon name={kind} size={14} />
              <span title={r.fire || undefined}>{r.fire ? r.fire : lead ? agentActivity(lead, lang) : t('starting')}</span>
            </span>
          </span>
          <span className="session-meta">
            <span className="mono">{formatDuration(now + clockOffsetMs - Date.parse(r.session.firstSeen))}</span>
            <span className="muted cows">
              <CowFace size={15} /> {r.agents.filter((a) => a.state !== 'ended').length}
            </span>
          </span>
        </button>
        <span className="session-tools">
          {r.running && r.run ? (
            <ConfirmButton className="icon-btn" title={t('stopRun')} question={`${t('stopRun')}?`} onConfirm={() => void stopRun(r.run!.id)}>
              <Icon name="stop" size={14} />
            </ConfirmButton>
          ) : (
            <button type="button" className="icon-btn" title={t('clearBarn')} aria-label={t('clearBarn')} onClick={() => void clear([r.session.id])}>
              <Icon name="close" size={14} />
            </button>
          )}
        </span>
        <span className="busy-bar">
          <span style={{ width: `${Math.round(r.busy * 100)}%` }} />
        </span>
        {subs.length > 0 && (
          <ul className="subs">
            {subs.map((a) => (
              <li key={a.key}>
                <button
                  type="button"
                  className={a.key === selectedAgent ? 'selected' : ''}
                  onClick={() => {
                    pick(r.session.id);
                    selectAgent(a.key);
                  }}
                >
                  <Icon name={a.attention ? 'attention' : 'prompt'} size={13} />
                  <span>
                    <strong>{roleLabel(a.role, lang)}</strong> · {agentActivity(a, lang)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </li>
    );
  };

  return (
    <aside className="side left">
      <header className="side-head">
        <h2>{t('barns')}</h2>
        <span className={`live conn-${connection}`}>{connection === 'live' ? t('receiving') : connection === 'connecting' ? t('syncing') : t('offline')}</span>
      </header>
      <p className="muted sub">{t('sessionsLine', { n: rows.length, m: helpers })}</p>
      <div className="stat-row">
        <div className="stat green">
          <b>{counts.working}</b>
          <span>{t('working')}</span>
        </div>
        <div className="stat amber">
          <b>{counts.attention}</b>
          <span>{t('needsYou')}</span>
        </div>
        <div className="stat gray">
          <b>{counts.idle}</b>
          <span>{t('resting')}</span>
        </div>
      </div>
      <label className="search">
        <Icon name="search" />
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('searchPlaceholder')} />
      </label>
      {finished.length > 0 && (
        <button type="button" className="btn clear-all" title={t('clearHint')} onClick={() => void clear(finished.map((r) => r.session.id))}>
          <Icon name="close" size={14} /> {t('clearDone', { n: finished.length })}
        </button>
      )}
      {error && <p className="error tiny">{error}</p>}
      <div className="side-scroll">
        {rows.length === 0 && <p className="muted pad">{t('noSessions')}</p>}
        {open.length > 0 && (
          <>
            <h3 className="group">
              {t('open')} <span>{open.length}</span>
            </h3>
            <ul className="sessions">{open.map(card)}</ul>
          </>
        )}
        {ended.length > 0 && (
          <>
            <h3 className="group">
              {t('ended')} <span>{ended.length}</span>
            </h3>
            <ul className="sessions">{ended.map(card)}</ul>
          </>
        )}
      </div>
    </aside>
  );
}
