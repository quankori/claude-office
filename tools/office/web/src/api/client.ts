import type { HistoryPage, SessionSummary, Snapshot } from '../types';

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
