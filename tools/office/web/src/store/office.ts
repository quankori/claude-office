import { useMemo } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type {
  AgentView,
  PermissionView,
  PlanView,
  PurgeMsg,
  RunLogLine,
  RunnerInfo,
  RunView,
  SessionView,
  Snapshot,
  StreamEventMsg,
} from '../types';

export type Connection = 'connecting' | 'live' | 'offline';

interface OfficeState {
  bootId: string | null;
  seq: number;
  clockOffsetMs: number; // serverTime - Date.now()
  staleAfterMs: number;
  sessions: Record<string, SessionView>;
  agents: Record<string, AgentView>;
  plans: PlanView[];
  permissions: PermissionView[];
  runs: RunView[];
  runner: RunnerInfo;
  runLogs: Record<string, RunLogLine[]>;
  connection: Connection;
  selectedSessionId: string | null;
  selectedAgentKey: string | null;
  alertsOn: boolean;

  applySnapshot: (snap: Snapshot) => void;
  applyEvent: (msg: StreamEventMsg) => void;
  applyPurge: (msg: PurgeMsg) => void;
  setPermissions: (list: PermissionView[]) => void;
  setPlans: (list: PlanView[]) => void;
  setRuns: (list: RunView[]) => void;
  upsertRun: (run: RunView) => void;
  appendRunLog: (runId: string, lines: RunLogLine[], replace?: boolean) => void;
  setConnection: (c: Connection) => void;
  selectSession: (id: string) => void;
  selectAgent: (key: string | null) => void;
  setAlertsOn: (on: boolean) => void;
}

const CLOSED = ['DONE', 'DROPPED'];
const MAX_LOG = 1500;

function newer(a: RunView, b: RunView): boolean {
  return Date.parse(a.updatedAt) > Date.parse(b.updatedAt);
}

/** Whether the session works on a ticket that is still open (planned, approved, not shipped or dropped). */
export function onOpenTicket(s: SessionView, plans: PlanView[]): boolean {
  if (!s.ticketKey) return false;
  const plan = plans.find((p) => p.ticketKey === s.ticketKey && (p.cwd && s.cwd ? p.cwd === s.cwd : p.project === s.project));
  return !plan || !CLOSED.includes(plan.status);
}

// Keep the selected room if it still exists; otherwise pick the barn of the open ticket, then the most recently
// active room (open rooms first).
export function pickSession(sessions: Record<string, SessionView>, current: string | null, plans: PlanView[] = []): string | null {
  if (current && sessions[current]) return current;
  const rank = (s: SessionView) => (s.ended ? 2 : onOpenTicket(s, plans) ? 0 : 1);
  const list = Object.values(sessions).sort(
    (a, b) => rank(a) - rank(b) || Date.parse(b.lastSeen) - Date.parse(a.lastSeen),
  );
  return list[0]?.id ?? null;
}

export const useOfficeStore = create<OfficeState>()((set) => ({
  bootId: null,
  seq: 0,
  clockOffsetMs: 0,
  staleAfterMs: 10 * 60_000,
  sessions: {},
  agents: {},
  plans: [],
  permissions: [],
  runs: [],
  runner: { enabled: false },
  runLogs: {},
  connection: 'connecting',
  selectedSessionId: null,
  selectedAgentKey: null,
  alertsOn: false,

  applySnapshot: (snap) =>
    set((st) => {
      const sessions = Object.fromEntries(snap.sessions.map((s) => [s.id, s]));
      const agents = Object.fromEntries(snap.agents.map((a) => [a.key, a]));
      return {
        bootId: snap.bootId,
        seq: snap.seq,
        clockOffsetMs: Date.parse(snap.serverTime) - Date.now(),
        staleAfterMs: snap.staleAfterMs,
        sessions,
        agents,
        plans: snap.plans ?? [],
        permissions: snap.permissions ?? [],
        runs: (snap.runs ?? []).map((r) => {
          const cur = st.runs.find((x) => x.id === r.id);
          return cur && newer(cur, r) ? cur : r; // a run update may arrive while the snapshot is in flight
        }),
        runner: snap.runner ?? { enabled: false },
        selectedSessionId: pickSession(sessions, st.selectedSessionId, snap.plans ?? []),
        selectedAgentKey: st.selectedAgentKey && agents[st.selectedAgentKey] ? st.selectedAgentKey : null,
      };
    }),

  applyEvent: (msg) =>
    set((st) => {
      if (msg.seq <= st.seq) return st;
      const agents = { ...st.agents, [msg.agent.key]: msg.agent };
      if (msg.lead) agents[msg.lead.key] = msg.lead;
      return {
        seq: msg.seq,
        agents,
        sessions: { ...st.sessions, [msg.session.id]: msg.session },
        plans: msg.plansChanged ? (msg.plans ?? []) : st.plans,
        selectedSessionId: st.selectedSessionId ?? msg.session.id,
      };
    }),

  applyPurge: (msg) =>
    set((st) => {
      const agents = { ...st.agents };
      for (const key of msg.agentKeys ?? []) delete agents[key];
      const sessions = { ...st.sessions };
      for (const id of msg.sessionIds ?? []) delete sessions[id];
      return {
        agents,
        sessions,
        plans: msg.plansChanged ? (msg.plans ?? []) : st.plans,
        selectedSessionId: pickSession(sessions, st.selectedSessionId, st.plans),
        selectedAgentKey: st.selectedAgentKey && agents[st.selectedAgentKey] ? st.selectedAgentKey : null,
      };
    }),

  setPermissions: (permissions) => set({ permissions }),
  setPlans: (plans) => set({ plans }),
  setRuns: (runs) =>
    set((st) => {
      const ids = new Set(runs.map((r) => r.id));
      return { runs, runLogs: Object.fromEntries(Object.entries(st.runLogs).filter(([id]) => ids.has(id))) };
    }),
  upsertRun: (run) =>
    set((st) => {
      const i = st.runs.findIndex((r) => r.id === run.id);
      if (i < 0) return { runs: [...st.runs, run] };
      if (newer(st.runs[i], run)) return st;
      const runs = [...st.runs];
      runs[i] = run;
      return { runs };
    }),
  appendRunLog: (runId, lines, replace = false) =>
    set((st) => {
      const old = st.runLogs[runId] ?? [];
      let next: RunLogLine[];
      if (replace) {
        const last = lines.at(-1)?.seq ?? 0;
        next = [...lines, ...old.filter((l) => l.seq > last)];
      } else {
        const last = old.at(-1)?.seq ?? 0;
        next = [...old, ...lines.filter((l) => l.seq > last)];
      }
      return { runLogs: { ...st.runLogs, [runId]: next.slice(-MAX_LOG) } };
    }),
  setConnection: (connection) => set({ connection }),
  selectSession: (id) => set({ selectedSessionId: id, selectedAgentKey: null }),
  selectAgent: (key) => set({ selectedAgentKey: key }),
  setAlertsOn: (alertsOn) => set({ alertsOn }),
}));

export function byFirstSeen(a: AgentView, b: AgentView): number {
  if (a.role === 'lead' && b.role !== 'lead') return -1;
  if (b.role === 'lead' && a.role !== 'lead') return 1;
  return Date.parse(a.firstSeen) - Date.parse(b.firstSeen) || a.key.localeCompare(b.key);
}

/** Agents of one room: the Lead first, then in order of appearance. */
export function useRoomAgents(sessionId: string | null): AgentView[] {
  const agents = useOfficeStore(
    useShallow((s) => Object.values(s.agents).filter((a) => a.sessionId === sessionId)),
  );
  return useMemo(() => [...agents].sort(byFirstSeen), [agents]);
}

/** Whether the agent has been silent long enough to fade out, at browser time nowMs. */
export function isStale(agent: AgentView, nowMs: number, clockOffsetMs: number, staleAfterMs: number): boolean {
  return nowMs + clockOffsetMs - Date.parse(agent.lastSeen) > staleAfterMs;
}

/** The run in progress, if any (the backend runs one at a time). */
export function activeRun(runs: RunView[]): RunView | undefined {
  return runs.find((r) => r.status === 'running');
}

/** The newest run of a session. */
export function latestRun(runs: RunView[], sessionId: string): RunView | undefined {
  let out: RunView | undefined;
  for (const r of runs) if (r.sessionId === sessionId && (!out || r.startedAt > out.startedAt)) out = r;
  return out;
}

/**
 * Why a barn is on fire: its run failed, or Claude stopped on an API error. Empty = not on fire. The fire goes out
 * when the ticket is shipped or dropped, or when a newer run for the same ticket started.
 */
export function fireReason(s: SessionView, runs: RunView[], plans: PlanView[] = []): string {
  const plan = sessionPlanStatus(s, plans);
  if (plan === 'DONE' || plan === 'DROPPED') return '';
  const run = latestRun(runs, s.id);
  if (run?.status === 'running') return '';
  if (run?.status === 'failed') {
    const retried = runs.some((r) => r.ticketKey === run.ticketKey && r.startedAt > run.startedAt);
    return retried ? '' : run.error || 'failed';
  }
  return s.error ?? '';
}

/** For each ticket, the session that worked on it last (the one that gets the truck when it ships). */
export function newestByTicket(sessions: SessionView[]): Map<string, string> {
  const out = new Map<string, SessionView>();
  for (const s of sessions) {
    if (!s.ticketKey) continue;
    const cur = out.get(s.ticketKey);
    if (!cur || Date.parse(s.lastSeen) > Date.parse(cur.lastSeen)) out.set(s.ticketKey, s);
  }
  return new Map([...out].map(([k, s]) => [k, s.id]));
}

/** The plan status of the ticket a session works on. */
export function sessionPlanStatus(s: SessionView, plans: PlanView[]): string | undefined {
  if (!s.ticketKey) return undefined;
  return plans.find((p) => p.ticketKey === s.ticketKey && (p.cwd && s.cwd ? p.cwd === s.cwd : p.project === s.project))?.status;
}
