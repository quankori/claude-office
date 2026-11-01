import { describe, expect, it } from 'vitest';
import type { TicketInfo } from '../types';
import { defaultTab, nextSteps } from './steps';

const ticket = (status: string | undefined, docs: string[], open = true): TicketInfo => ({
  key: 'ABC-1',
  status,
  open,
  docs,
  updatedAt: '2026-11-01T10:00:00Z',
  tokens: 0,
});

describe('nextSteps', () => {
  it('follows the ticket flow', () => {
    expect(nextSteps(ticket('WAITING_APPROVAL', ['ticket', 'plan']))).toEqual(['approve', 'approveRun', 'replan', 'drop']);
    expect(nextSteps(ticket('APPROVED', ['ticket', 'plan', 'approval']))).toEqual(['implement', 'drop']);
    expect(nextSteps(ticket('APPROVED', ['plan', 'review', 'summary']))).toEqual(['ship', 'implement', 'drop']);
    expect(nextSteps(ticket(undefined, ['ticket']))).toEqual(['replan', 'drop']);
    expect(nextSteps(ticket('DONE', ['plan', 'done'], false))).toEqual([]);
  });
});

describe('defaultTab', () => {
  it('opens what the user needs to read next', () => {
    expect(defaultTab(ticket('WAITING_APPROVAL', ['plan']))).toBe('plan');
    expect(defaultTab(ticket('APPROVED', ['plan', 'review']))).toBe('review');
    expect(defaultTab(ticket('DONE', ['plan', 'done'], false))).toBe('result');
    expect(defaultTab(undefined)).toBe('log');
  });
});
