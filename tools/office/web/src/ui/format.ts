import type { SessionView } from '../types';

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h${String(m % 60).padStart(2, '0')}m`;
}

export function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString(undefined, { hour12: false });
}

export function shortId(id: string): string {
  return id.replace(/^replay-\d+-/, '').slice(0, 6);
}

export function roomLabel(s: Pick<SessionView, 'id' | 'project' | 'ticketKey'>): string {
  return `${s.project} · ${s.ticketKey ?? '—'} · #${shortId(s.id)}`;
}

export type EventKind = 'all' | 'tool' | 'attention' | 'lifecycle';

export function eventKind(hook: string): Exclude<EventKind, 'all'> {
  if (hook === 'PreToolUse' || hook === 'PostToolUse' || hook === 'PostToolUseFailure') return 'tool';
  if (hook === 'PermissionRequest' || hook === 'Notification') return 'attention';
  return 'lifecycle';
}
