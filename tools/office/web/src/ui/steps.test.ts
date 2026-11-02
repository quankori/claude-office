import { describe, expect, it } from 'vitest';
import type { TicketInfo } from '../types';
import { defaultTab, isTask, nextSteps, parseTicketInput } from './steps';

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

describe('parseTicketInput', () => {
  it('tells a Jira key from a task description', () => {
    expect(parseTicketInput(' chat-123 ')).toEqual({ kind: 'key', key: 'CHAT-123' });
    expect(parseTicketInput('TASK-202611021437')).toEqual({ kind: 'key', key: 'TASK-202611021437' });
    expect(parseTicketInput('Thêm nút dark mode vào trang settings')).toEqual({ kind: 'task', text: 'Thêm nút dark mode vào trang settings' });
    expect(parseTicketInput('ABC XZZ fix the login redirect\nsecond line')).toEqual({ kind: 'task', text: 'ABC XZZ fix the login redirect\nsecond line' });
    expect(parseTicketInput('CHAT-12a')).toEqual({ kind: 'badKey' });
    expect(parseTicketInput('fix it')).toEqual({ kind: 'short' });
    expect(parseTicketInput('   ')).toEqual({ kind: 'empty' });
  });

  it('knows local task keys', () => {
    expect(isTask('TASK-202611021437')).toBe(true);
    expect(isTask('TASK-123')).toBe(false);
    expect(isTask('CHAT-202611021437')).toBe(false);
  });
});
