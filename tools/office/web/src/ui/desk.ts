import { create } from 'zustand';

/** Tabs of the ticket view; each groups documents of .claude/work/<KEY>/ (code and log are live views). */
export type DeskTab = 'ticket' | 'plan' | 'code' | 'tests' | 'review' | 'result' | 'log' | 'tokens';

export const TAB_DOCS: Record<DeskTab, string[]> = {
  ticket: ['ticket', 'data-answers'],
  plan: ['plan', 'approval'],
  code: ['state'],
  tests: ['test-report', 'test-plan'],
  review: ['review'],
  result: ['summary', 'ship-log', 'jira-comment', 'done', 'dropped'],
  log: [],
  tokens: [],
};

interface DeskState {
  key: string | null;
  tab: DeskTab;
  runId: string | null;
  open: (key: string, tab?: DeskTab, runId?: string | null) => void;
  setTab: (tab: DeskTab) => void;
  close: () => void;
}

export const useDesk = create<DeskState>()((set) => ({
  key: null,
  tab: 'plan',
  runId: null,
  open: (key, tab = 'plan', runId = null) => set({ key, tab, runId }),
  setTab: (tab) => set({ tab }),
  close: () => set({ key: null, runId: null }),
}));
