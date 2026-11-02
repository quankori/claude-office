import type {
  HistoryPage,
  PlanView,
  RepoDiff,
  RunCommand,
  RunLogLine,
  RunView,
  SessionSummary,
  Snapshot,
  TicketList,
  TicketUsage,
} from '../types';

async function getJSON<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal, headers: { Accept: 'application/json' } });
  if (!res.ok) {
    throw new Error(`${url}: HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export function fetchState(signal?: AbortSignal): Promise<Snapshot> {
  return getJSON<Snapshot>('/state', signal);
}

export interface HistoryFilter {
  session?: string;
  agent?: string;
}

export function fetchHistory(
  filter: HistoryFilter & { before?: number; limit?: number },
  signal?: AbortSignal,
): Promise<HistoryPage> {
  const params = new URLSearchParams();
  if (filter.session) params.set('session', filter.session);
  if (filter.agent) params.set('agent', filter.agent);
  if (filter.before) params.set('before', String(filter.before));
  params.set('limit', String(filter.limit ?? 50));
  return getJSON<HistoryPage>(`/history?${params.toString()}`, signal);
}

export function fetchSessions(signal?: AbortSignal): Promise<SessionSummary[]> {
  return getJSON<SessionSummary[]>('/sessions', signal);
}

/** Actions of the user in the dashboard; the backend accepts them only with this header. */
async function act<T>(url: string, body: unknown): Promise<T | null> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-AI-Office': '1' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error((await res.text()).trim() || `HTTP ${res.status}`);
  return res.status === 204 ? null : ((await res.json()) as T);
}

export function decidePermission(id: string, decision: 'allow' | 'deny'): Promise<null> {
  return act<null>(`/permissions/${encodeURIComponent(id)}/decide`, { decision });
}

export interface PlanText {
  ticketKey: string;
  status: string;
  markdown: string;
}

export function fetchPlan(cwd: string, key: string, signal?: AbortSignal): Promise<PlanText> {
  const q = new URLSearchParams({ cwd, key });
  return getJSON<PlanText>(`/plan?${q.toString()}`, signal);
}

export function approvePlan(cwd: string, ticketKey: string): Promise<{ plans: PlanView[] } | null> {
  return act<{ plans: PlanView[] }>('/plan/approve', { cwd, ticketKey });
}

/** Starts "/<command> <KEY> [notes]" as Claude Code in the workspace. */
export function startRun(command: RunCommand, ticketKey: string, notes = ''): Promise<RunView | null> {
  return act<RunView>('/actions/runs', { command, ticketKey, notes });
}

/** Plans a local task from a description (no Jira): the backend picks its key TASK-<time> and runs /ticket. */
export function startTaskRun(task: string): Promise<RunView | null> {
  return act<RunView>('/actions/runs', { command: 'ticket', task });
}

export function replyRun(id: string, text: string): Promise<RunView | null> {
  return act<RunView>(`/actions/runs/${encodeURIComponent(id)}/reply`, { text });
}

export function stopRun(id: string): Promise<null> {
  return act<null>(`/actions/runs/${encodeURIComponent(id)}/stop`, {});
}

export function fetchRunLog(id: string, signal?: AbortSignal): Promise<{ run: RunView; lines: RunLogLine[] }> {
  return getJSON(`/runs/${encodeURIComponent(id)}/log`, signal);
}

/** Clears barns from the farm; sessions with a run in progress are kept (busy). */
export function dismissSessions(ids: string[]): Promise<{ removed: string[]; busy: string[] } | null> {
  return act('/actions/dismiss', { ids });
}

export function fetchTickets(signal?: AbortSignal): Promise<TicketList> {
  return getJSON<TicketList>('/tickets', signal);
}

export function fetchTicketDoc(key: string, name: string, signal?: AbortSignal): Promise<{ markdown: string }> {
  return getJSON(`/tickets/${encodeURIComponent(key)}/docs/${encodeURIComponent(name)}`, signal);
}

export function fetchTicketDiff(key: string, signal?: AbortSignal): Promise<{ repos: RepoDiff[] }> {
  return getJSON(`/tickets/${encodeURIComponent(key)}/diff`, signal);
}

export function fetchTicketUsage(key: string, signal?: AbortSignal): Promise<{ usage: TicketUsage; runCostUsd: number }> {
  return getJSON(`/tickets/${encodeURIComponent(key)}/usage`, signal);
}
