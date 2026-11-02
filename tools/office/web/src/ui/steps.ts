import type { TicketInfo } from '../types';
import type { DeskTab } from './desk';

export const KEY_RE = /^[A-Z][A-Z0-9]+-[0-9]+$/;

/** A local task: typed as a description instead of a Jira key (TASK-<YYYYMMDDHHMM>, no Jira behind it). */
export const TASK_RE = /^TASK-[0-9]{12}$/;

export function isTask(key: string): boolean {
  return TASK_RE.test(key);
}

/** What was typed in the ticket box: a ticket key, a task description, or neither yet. */
export type TicketInput =
  | { kind: 'key'; key: string }
  | { kind: 'task'; text: string }
  | { kind: 'empty' | 'badKey' | 'short' };

export function parseTicketInput(raw: string): TicketInput {
  const text = raw.trim();
  if (text === '') return { kind: 'empty' };
  const key = text.toUpperCase();
  if (KEY_RE.test(key)) return { kind: 'key', key };
  if (!/\s/.test(text) && /^[A-Za-z][A-Za-z0-9]*-/.test(text)) return { kind: 'badKey' }; // a mistyped key
  if ([...text].length < 8) return { kind: 'short' };
  return { kind: 'task', text };
}

/** What the user can do with an open ticket; each step is a slash command (approve can also edit the plan file). */
export type Step = 'approve' | 'approveRun' | 'implement' | 'ship' | 'replan' | 'drop';

/** /implement already ran once: its reports exist. */
export function implemented(t: TicketInfo): boolean {
  return t.docs.some((d) => d === 'summary' || d === 'review' || d === 'test-report');
}

export function nextSteps(t: TicketInfo): Step[] {
  if (!t.open) return [];
  switch (t.status ?? '') {
    case 'WAITING_APPROVAL':
      return ['approve', 'approveRun', 'replan', 'drop'];
    case 'APPROVED':
      return implemented(t) ? ['ship', 'implement', 'drop'] : ['implement', 'drop'];
    case '':
      return ['replan', 'drop'];
    default:
      return ['drop'];
  }
}

/** The tab to open first for a ticket. */
export function defaultTab(t: TicketInfo | undefined): DeskTab {
  if (!t) return 'log';
  if (t.status === 'DONE' || t.status === 'DROPPED') return 'result';
  if (t.status === 'APPROVED' && t.docs.includes('review')) return 'review';
  if (t.docs.includes('plan')) return 'plan';
  return 'ticket';
}
