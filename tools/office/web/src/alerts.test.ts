import { describe, expect, it } from 'vitest';
import { detectBanners, type Watched } from './alerts';
import type { PlanView, RunView, SessionView } from './types';

const run = (status: RunView['status'], extra: Partial<RunView> = {}): RunView => ({
  id: 'r1',
  sessionId: 's1',
  command: 'ticket',
  ticketKey: 'ABC-1',
  prompt: '/ticket ABC-1',
  cwd: '/w',
  status,
  turns: 1,
  waiting: 0,
  startedAt: '2026-11-01T10:00:00Z',
  updatedAt: '2026-11-01T10:00:00Z',
  costUsd: 0,
  ...extra,
});

const plan = (status: string): PlanView => ({ cwd: '/w', project: 'w', ticketKey: 'ABC-1', status, source: 'file', updatedAt: '' });
const session = (error?: string): SessionView => ({ id: 's1', project: 'w', cwd: '/w', ticketKey: 'ABC-1', firstSeen: '', lastSeen: '', ended: false, error });
const state = (w: Partial<Watched>): Watched => ({ runs: [], plans: [], sessions: {}, ...w });

describe('detectBanners', () => {
  it('celebrates a shipped ticket once, and not the run that shipped it', () => {
    const before = state({ runs: [run('running', { command: 'implement' })], plans: [plan('APPROVED')] });
    const after = state({ runs: [run('finished', { command: 'implement' })], plans: [plan('DONE')] });
    expect(detectBanners(before, after)).toEqual([{ kind: 'done', reason: 'shipped', key: 'ABC-1' }]);
    expect(detectBanners(after, after)).toEqual([]);
  });

  it('sets the barn on fire when a run fails or Claude stops on an API error', () => {
    const failed = detectBanners(state({ runs: [run('running')] }), state({ runs: [run('failed', { error: 'overloaded' })] }));
    expect(failed).toMatchObject([{ kind: 'fire', reason: 'runFailed', detail: 'overloaded', runId: 'r1' }]);
    const api = detectBanners(state({ sessions: { s1: session() } }), state({ sessions: { s1: session('rate_limit') } }));
    expect(api).toMatchObject([{ kind: 'fire', reason: 'apiError', key: 'ABC-1' }]);
  });

  it('says when a plan is ready, when implement stopped before shipping, and stays quiet on a stop', () => {
    expect(detectBanners(state({ runs: [run('running')] }), state({ runs: [run('finished')] }))).toMatchObject([
      { kind: 'ready', reason: 'planReady' },
    ]);
    const impl = { command: 'implement' as const };
    expect(detectBanners(state({ runs: [run('running', impl)] }), state({ runs: [run('finished', impl)] }))).toMatchObject([
      { kind: 'warn', reason: 'notShipped' },
    ]);
    expect(detectBanners(state({ runs: [run('running')] }), state({ runs: [run('stopped')] }))).toEqual([]);
  });
});

describe('detectBanners for a blocked prompt', () => {
  it('warns, with the hook reason, without setting the barn on fire', () => {
    const seeds = detectBanners(state({ runs: [run('running')] }), state({ runs: [run('blocked', { error: 'ABC-9 is still open' })] }));
    expect(seeds).toMatchObject([{ kind: 'warn', reason: 'blocked', detail: 'ABC-9 is still open' }]);
  });
});
