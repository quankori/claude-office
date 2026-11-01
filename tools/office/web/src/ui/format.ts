import type { Lang } from '../farm/view';
import type { SessionView } from '../types';

export function formatDuration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m${String(s % 60).padStart(2, '0')}s`;
  const h = Math.floor(m / 60);
  return `${h}h${String(m % 60).padStart(2, '0')}m`;
}

/** 9097221 → "9.1M", 649048 → "649K", 812 → "812". */
export function formatTokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}K`;
  return String(n);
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

export type ActivityKind = 'read' | 'edit' | 'command' | 'web' | 'jira' | 'db' | 'delegate' | 'attention' | 'prompt' | 'lifecycle';

/** What an event (or an agent's current tool) is about, for icons and filters. */
export function activityKind(e: { hook: string; tool?: string }): ActivityKind {
  if (e.hook === 'PermissionRequest' || e.hook === 'Notification') return 'attention';
  if (e.hook === 'UserPromptSubmit') return 'prompt';
  const tool = e.tool ?? '';
  if (!tool) return 'lifecycle';
  if (/^mcp__(atlassian|jira|confluence)/i.test(tool)) return 'jira';
  if (/^mcp__db__/.test(tool)) return 'db';
  if (/^(Read|Grep|Glob|LS|NotebookRead)$/.test(tool)) return 'read';
  if (/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(tool)) return 'edit';
  if (/^(Bash|BashOutput|KillShell)$/.test(tool)) return 'command';
  if (/^(WebFetch|WebSearch)$/.test(tool) || tool.startsWith('mcp__')) return 'web';
  if (tool === 'Agent' || tool === 'Task') return 'delegate';
  return 'lifecycle';
}

const WORDS = {
  en: {
    SessionStart: 'Session started',
    SessionEnd: 'Session ended',
    SubagentStart: 'Joined the barn',
    SubagentStop: 'Finished',
    Stop: 'Done, waiting for you',
    StopFailure: 'Stopped on an error',
    failed: 'failed',
    needsYou: 'Needs you',
    read: 'Read',
    search: 'Search',
    edit: 'Edit',
    write: 'Write',
    run: 'Run',
    webSearch: 'Search the web',
    fetch: 'Fetch',
    db: 'Query DB',
    delegate: 'Delegate',
    prompt: 'Prompt',
  },
  vi: {
    SessionStart: 'Bắt đầu phiên',
    SessionEnd: 'Kết thúc phiên',
    SubagentStart: 'Vào chuồng',
    SubagentStop: 'Làm xong',
    Stop: 'Xong, chờ bạn',
    StopFailure: 'Dừng vì lỗi',
    failed: 'bị lỗi',
    needsYou: 'Cần bạn',
    read: 'Đọc',
    search: 'Tìm',
    edit: 'Sửa',
    write: 'Ghi',
    run: 'Chạy',
    webSearch: 'Tìm trên web',
    fetch: 'Mở',
    db: 'Truy vấn DB',
    delegate: 'Giao việc',
    prompt: 'Lệnh',
  },
} as const;

/** One line describing an event: "Edit src/routes/cart.ts", "Run npm test", "Needs you: …". */
export function activityText(e: { hook: string; tool?: string; target?: string }, lang: Lang = 'en'): string {
  const w = WORDS[lang];
  const target = e.target ?? '';
  const kind = activityKind(e);
  const verb: Partial<Record<ActivityKind, string>> = {
    read: e.tool === 'Grep' || e.tool === 'Glob' ? w.search : w.read,
    edit: e.tool === 'Write' ? w.write : w.edit,
    command: w.run,
    web: e.tool === 'WebSearch' ? w.webSearch : e.tool?.startsWith('mcp__') ? e.tool.split('__')[1] : w.fetch,
    jira: 'Jira',
    db: w.db,
    delegate: w.delegate,
    prompt: w.prompt,
  };
  if (kind === 'attention') return target ? `${w.needsYou}: ${target}` : w.needsYou;
  if (kind === 'lifecycle') {
    if (e.hook === 'PostToolUseFailure') return `${e.tool ?? 'Tool'} ${w.failed}${target ? `: ${target}` : ''}`;
    if (e.hook === 'StopFailure') return `${w.StopFailure}${target ? `: ${target}` : ''}`;
    return (w as Record<string, string>)[e.hook] ?? e.hook;
  }
  if (kind === 'jira' && e.tool) {
    const action = e.tool.split('__').pop() ?? '';
    return `Jira ${action.replace(/^(jira|confluence)_/, '').replace(/_/g, ' ')}${target ? `: ${target}` : ''}`;
  }
  return target ? `${verb[kind]} ${target}` : (verb[kind] ?? e.hook);
}
