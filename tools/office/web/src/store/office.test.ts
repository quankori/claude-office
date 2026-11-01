import { describe, expect, it } from 'vitest';
import type { PlanView, SessionView } from '../types';
import { fireReason, onOpenTicket, pickSession } from './office';

function session(id: string, minute: number, extra: Partial<SessionView> = {}): SessionView {
  const t = new Date(Date.UTC(2026, 10, 1, 8, minute)).toISOString();
  return { id, project: 'shop', cwd: '/w', firstSeen: t, lastSeen: t, ended: false, ...extra };
}

function plan(ticketKey: string, status: string): PlanView {
  return { cwd: '/w', project: 'shop', ticketKey, status, source: 'file', updatedAt: new Date().toISOString() };
}

describe('pickSession (which barn to show)', () => {
  it('prefers the session working on the open ticket over a newer one', () => {
    const sessions = { a: session('a', 1, { ticketKey: 'CHAT-123' }), b: session('b', 9) };
    expect(pickSession(sessions, null, [plan('CHAT-123', 'APPROVED')])).toBe('a');
  });

  it('ignores tickets that are shipped or dropped', () => {
    const sessions = { a: session('a', 1, { ticketKey: 'CHAT-123' }), b: session('b', 9) };
    expect(pickSession(sessions, null, [plan('CHAT-123', 'DONE')])).toBe('b');
    expect(onOpenTicket(sessions.a, [plan('CHAT-123', 'DROPPED')])).toBe(false);
  });

  it('keeps the barn the user picked', () => {
    const sessions = { a: session('a', 1, { ticketKey: 'CHAT-123' }), b: session('b', 9) };
    expect(pickSession(sessions, 'b', [plan('CHAT-123', 'APPROVED')])).toBe('b');
  });
});

describe('fireReason (is the barn on fire)', () => {
  const run = (id: string, status: 'failed' | 'finished' | 'running', startedAt: string, sessionId = 'a') => ({
    id,
    sessionId,
    command: 'implement' as const,
    ticketKey: 'CHAT-123',
    prompt: '',
    cwd: '/w',
    status,
    turns: 1,
    waiting: 0,
    startedAt,
    updatedAt: startedAt,
    error: 'overloaded',
    costUsd: 0,
  });
  const a = session('a', 1, { ticketKey: 'CHAT-123' });

  it('burns after a failed run or an API error', () => {
    expect(fireReason(a, [run('r1', 'failed', '2026-11-01T08:00:00Z')])).toBe('overloaded');
    expect(fireReason({ ...a, error: 'rate_limit' }, [])).toBe('rate_limit');
  });

  it('goes out when the ticket ships or a newer run of it starts', () => {
    const failed = run('r1', 'failed', '2026-11-01T08:00:00Z');
    expect(fireReason(a, [failed], [plan('CHAT-123', 'DONE')])).toBe('');
    expect(fireReason(a, [failed, run('r2', 'running', '2026-11-01T08:05:00Z', 'b')])).toBe('');
  });
});
