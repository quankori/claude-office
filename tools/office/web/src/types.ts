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
}

export interface PermissionView {
  id: string;
  sessionId: string;
  agentKey: string;
  role: string;
  project: string;
  tool: string;
  target: string;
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
