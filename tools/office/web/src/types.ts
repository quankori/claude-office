// Types matching the JSON of the Go backend (tools/office/server/internal/...).

export type AgentState =
  | 'idle'
  | 'thinking'
  | 'reading'
  | 'typing'
  | 'terminal'
  | 'jira'
  | 'db'
  | 'delegating'
  | 'working'
  | 'waiting'
  | 'arriving'
  | 'break'
  | 'ended';

export interface OfficeEvent {
  seq: number;
  ts: string;
  sessionId: string;
  project: string;
  cwd: string;
  agentKey: string;
  agentId?: string;
  role: string;
  hook: string;
  state: AgentState | '';
  tool?: string;
  target?: string;
  ticketKey?: string;
  command?: string;
  planKey?: string;
  attention: boolean;
}

export interface AgentView {
  key: string;
  sessionId: string;
  agentId?: string;
  role: string;
  state: AgentState;
  tool?: string;
  target?: string;
  attention: boolean;
  firstSeen: string;
  stateSince: string;
  lastSeen: string;
  stale: boolean;
}

export interface SessionView {
  id: string;
  project: string;
  cwd: string;
  ticketKey?: string;
  lastCommand?: string;
  firstSeen: string;
  lastSeen: string;
  ended: boolean;
  /** Why the last turn stopped on an API error (StopFailure hook). */
  error?: string;
}

export interface PermissionView {
  id: string;
  sessionId: string;
  agentKey: string;
  role: string;
  project: string;
  tool: string;
  target: string;
  /** Set when a run started in the dashboard asks: there is no terminal to fall back to. */
  runId?: string;
  ticketKey?: string;
  createdAt: string;
  expiresAt: string;
}

export interface PermissionsMsg {
  permissions: PermissionView[] | null;
}

export interface PlansMsg {
  plans: PlanView[] | null;
}

/** WAITING_APPROVAL | APPROVED | DONE (shipped) | DROPPED, or whatever the plan's Status line says. */
export interface PlanView {
  cwd: string;
  project: string;
  ticketKey: string;
  status: string;
  source: 'file' | 'inferred';
  updatedAt: string;
}

export interface Snapshot {
  bootId: string;
  seq: number;
  serverTime: string;
  staleAfterMs: number;
  sessions: SessionView[];
  agents: AgentView[];
  plans: PlanView[];
  permissions?: PermissionView[];
  runs?: RunView[];
  runner?: RunnerInfo;
}

export type RunCommand = 'ticket' | 'approve' | 'implement' | 'ship' | 'drop';
export type RunStatus = 'running' | 'finished' | 'failed' | 'blocked' | 'stopped';

/** Claude Code started from the dashboard (tools/office/server/internal/runner). */
export interface RunView {
  id: string;
  sessionId: string;
  command: RunCommand;
  ticketKey: string;
  prompt: string;
  cwd: string;
  status: RunStatus;
  turns: number;
  waiting: number;
  startedAt: string;
  updatedAt: string;
  endedAt?: string;
  result?: string;
  error?: string;
  costUsd: number;
}

export interface RunLogLine {
  seq: number;
  ts: string;
  kind: 'user' | 'text' | 'tool' | 'result' | 'error' | 'info';
  text: string;
}

export interface RunnerInfo {
  enabled: boolean;
  bin?: string;
  workspace?: string;
  problem?: string;
}

export interface RunMsg {
  run: RunView;
}

export interface RunsMsg {
  runs: RunView[] | null;
}

export interface RunLogMsg {
  runId: string;
  lines: RunLogLine[] | null;
}

/** A folder .claude/work/<KEY>/ of the workspace. */
export interface TicketInfo {
  key: string;
  /** Local tasks (TASK-…): the first line of the description. */
  title?: string;
  status?: string;
  open: boolean;
  docs: string[];
  updatedAt: string;
  /** Every token Claude Code spent on the ticket, cache reads included. */
  tokens: number;
}

export interface TokenCounts {
  input: number;
  output: number;
  cacheWrite: number;
  cacheRead: number;
  calls: number;
}

export interface TicketUsage {
  key: string;
  tokens: TokenCounts;
  total: number;
  sessions: number;
  parts: { agent: string; model: string; tokens: TokenCounts }[] | null;
}

export interface TicketList {
  workspace: string;
  open: string;
  tickets: TicketInfo[];
}

export interface RepoDiff {
  repo: string;
  branch: string;
  base: string;
  current: string;
  live: boolean;
  patch: string;
  truncated?: boolean;
  error?: string;
}

export interface StreamEventMsg {
  bootId: string;
  seq: number;
  event: OfficeEvent;
  session: SessionView;
  agent: AgentView;
  lead?: AgentView;
  plansChanged: boolean;
  plans?: PlanView[];
}

export interface PurgeMsg {
  agentKeys: string[] | null;
  sessionIds: string[] | null;
  plansChanged: boolean;
  plans?: PlanView[];
}

export interface HelloMsg {
  bootId: string;
  seq: number;
}

export interface HistoryPage {
  items: OfficeEvent[];
  nextBefore: number;
}

export interface SessionSummary {
  id: string;
  project: string;
  ticketKey?: string;
  firstSeen: string;
  lastSeen: string;
  events: number;
  ended: boolean;
}
