import { useMemo } from 'react';
import { create } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import type { AgentView, PermissionView, PlanView, PurgeMsg, SessionView, Snapshot, StreamEventMsg } from '../types';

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
  connection: Connection;
  selectedSessionId: string | null;
  selectedAgentKey: string | null;
  alertsOn: boolean;

  applySnapshot: (snap: Snapshot) => void;
  applyEvent: (msg: StreamEventMsg) => void;
  applyPurge: (msg: PurgeMsg) => void;
  setPermissions: (list: PermissionView[]) => void;
  setPlans: (list: PlanView[]) => void;
  setConnection: (c: Connection) => void;
  selectSession: (id: string) => void;
  selectAgent: (key: string | null) => void;
  setAlertsOn: (on: boolean) => void;
}

const CLOSED = ['DONE', 'DROPPED'];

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
