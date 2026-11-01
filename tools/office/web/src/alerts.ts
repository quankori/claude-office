// Big signals the user can see from across the room: a ticket shipped (the cattle truck), a barn on fire (a run
// failed or Claude stopped on an API error), a plan ready to read. Detected by comparing two store states.
import { create } from 'zustand';
import type { PlanView, RunCommand, RunView, SessionView } from './types';

export type BannerKind = 'done' | 'fire' | 'ready' | 'warn' | 'info';
export type BannerReason = 'shipped' | 'runFailed' | 'apiError' | 'blocked' | 'planReady' | 'notShipped' | 'finished';

export interface BannerSeed {
  kind: BannerKind;
  reason: BannerReason;
  key?: string;
  sessionId?: string;
  runId?: string;
  command?: RunCommand;
  detail?: string;
}

export interface Banner extends BannerSeed {
  id: string;
  at: number;
}

export interface Watched {
  runs: RunView[];
  plans: PlanView[];
  sessions: Record<string, SessionView>;
}

/** What changed between two states that deserves a banner. */
export function detectBanners(prev: Watched, next: Watched): BannerSeed[] {
  const out: BannerSeed[] = [];
  const planKey = (p: PlanView) => `${p.cwd || p.project}|${p.ticketKey}`;
  const before = new Map(prev.plans.map((p) => [planKey(p), p.status]));
  const shipped = new Set<string>();
  for (const p of next.plans) {
    const was = before.get(planKey(p));
    if (p.status === 'DONE' && was !== undefined && was !== 'DONE') {
      shipped.add(p.ticketKey);
      const barn = Object.values(next.sessions)
        .filter((s) => s.ticketKey === p.ticketKey)
        .sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen))[0];
      out.push({ kind: 'done', reason: 'shipped', key: p.ticketKey, ...(barn ? { sessionId: barn.id } : {}) });
    }
  }

  const prevRuns = new Map(prev.runs.map((r) => [r.id, r]));
  for (const r of next.runs) {
    const was = prevRuns.get(r.id);
    if (was?.status !== 'running' || r.status === 'running') continue;
    const base = { key: r.ticketKey, sessionId: r.sessionId, runId: r.id, command: r.command };
    if (r.status === 'failed') {
      out.push({ ...base, kind: 'fire', reason: 'runFailed', detail: r.error });
    } else if (r.status === 'blocked') {
      out.push({ ...base, kind: 'warn', reason: 'blocked', detail: r.error });
    } else if (r.status === 'finished') {
      if (r.turns === 1 && r.command === 'ticket') out.push({ ...base, kind: 'ready', reason: 'planReady' });
      else if (r.turns === 1 && (r.command === 'implement' || r.command === 'ship')) {
        if (!shipped.has(r.ticketKey)) out.push({ ...base, kind: 'warn', reason: 'notShipped' });
      } else out.push({ ...base, kind: 'info', reason: 'finished' });
    }
  }

  for (const s of Object.values(next.sessions)) {
    if (s.error && prev.sessions[s.id]?.error !== s.error) {
      out.push({ kind: 'fire', reason: 'apiError', key: s.ticketKey, sessionId: s.id, detail: s.error });
    }
  }
  return out;
}

const RANK: Record<BannerKind, number> = { fire: 0, done: 1, ready: 2, warn: 3, info: 4 };
const MAX = 8;
let seq = 0;

interface BannerState {
  list: Banner[];
  push: (seeds: BannerSeed[]) => Banner[];
  dismiss: (id: string) => void;
  dismissSession: (sessionId: string) => void;
  /** Drops the warnings of a ticket that are out of date (it shipped, or the user started it again). */
  settle: (key: string) => void;
}

export const useBanners = create<BannerState>()((set, get) => ({
  list: [],
  push: (seeds) => {
    const now = Date.now();
    const fresh = seeds
      .filter((b) => !get().list.some((o) => o.reason === b.reason && o.key === b.key && o.runId === b.runId && now - o.at < 10_000))
      .map((b) => ({ ...b, id: `b${++seq}`, at: now }));
    if (fresh.length) {
      const shipped = new Set(fresh.filter((b) => b.reason === 'shipped').map((b) => b.key));
      set((st) => ({
        list: [...fresh, ...st.list.filter((b) => !(shipped.has(b.key) && b.kind !== 'done' && b.kind !== 'info'))].slice(0, MAX),
      }));
    }
    return fresh;
  },
  dismiss: (id) => set((st) => ({ list: st.list.filter((b) => b.id !== id) })),
  dismissSession: (sessionId) => set((st) => ({ list: st.list.filter((b) => b.sessionId !== sessionId) })),
  settle: (key) => set((st) => ({ list: st.list.filter((b) => b.key !== key || b.kind === 'done') })),
}));

/** The banners to show, most urgent first, then newest. */
export function sortBanners(list: Banner[]): Banner[] {
  return [...list].sort((a, b) => RANK[a.kind] - RANK[b.kind] || b.at - a.at);
}
