import type { TicketInfo } from '../types';
import type { DeskTab } from './desk';

export const KEY_RE = /^[A-Z][A-Z0-9]+-[0-9]+$/;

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
