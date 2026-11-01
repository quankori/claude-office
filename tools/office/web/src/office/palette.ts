import type { Lang } from '../farm/view';
import type { AgentState } from '../types';

export interface RolePalette {
  shirt: string;
  shirtDark: string;
  hair: string;
  tie?: string;
}

const ROLE_PALETTES: Record<string, RolePalette> = {
  lead: { shirt: '#2f3b63', shirtDark: '#222b4a', hair: '#3a2a20', tie: '#d64545' },
  'ticket-analyst': { shirt: '#8a5cc7', shirtDark: '#6c45a0', hair: '#2b1f1a' },
  'backend-go': { shirt: '#2fb3c4', shirtDark: '#22899a', hair: '#5a3a22' },
  'frontend-react': { shirt: '#4a7fe0', shirtDark: '#365fb0', hair: '#c9a24a' },
  'qa-automation': { shirt: '#4caf6a', shirtDark: '#3a8751', hair: '#2b1f1a' },
  'compat-reviewer': { shirt: '#d65252', shirtDark: '#a83c3c', hair: '#6b4a32' },
  'db-reader': { shirt: '#e0b23a', shirtDark: '#b38a25', hair: '#3d2b22' },
};

const ROLE_LABELS: Record<string, string> = {
  lead: 'Lead',
  'ticket-analyst': 'Ticket analyst',
  'backend-go': 'Backend Go',
  'frontend-react': 'Frontend React',
  'qa-automation': 'QA automation',
  'compat-reviewer': 'Compat reviewer',
  'db-reader': 'DB reader',
};

const ROLE_LABELS_VI: Record<string, string> = {
  lead: 'Bò đầu đàn',
  'ticket-analyst': 'Phân tích ticket',
  'backend-go': 'Backend Go',
  'frontend-react': 'Frontend React',
  'qa-automation': 'QA tự động',
  'compat-reviewer': 'Review tương thích',
  'db-reader': 'Đọc DB',
};

const STATE_LABELS_VI: Record<AgentState, string> = {
  idle: 'Rảnh',
  thinking: 'Đang nghĩ',
  reading: 'Đang đọc',
  typing: 'Đang gõ',
  terminal: 'Chạy lệnh',
  jira: 'Ở bảng Jira',
  db: 'Ở bồn sữa (DB)',
  delegating: 'Giao việc',
  working: 'Đang làm',
  waiting: 'Cần bạn',
  arriving: 'Đang tới',
  break: 'Nghỉ ăn cỏ',
  ended: 'Đã xong',
};

export const STATE_LABELS: Record<AgentState, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  reading: 'Reading',
  typing: 'Typing',
  terminal: 'Terminal',
  jira: 'At the Jira board',
  db: 'At the milk tanks (DB)',
  delegating: 'Delegating',
  working: 'Working',
  waiting: 'Needs you',
  arriving: 'Arriving',
  break: 'Munching hay',
  ended: 'Ended',
};

function hashHue(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 360;
  return h;
}

export function paletteFor(role: string): RolePalette {
  const known = ROLE_PALETTES[role];
  if (known) return known;
  const hue = hashHue(role);
  return { shirt: `hsl(${hue}, 30%, 58%)`, shirtDark: `hsl(${hue}, 30%, 45%)`, hair: '#4a3a2e' };
}

export function roleLabel(role: string, lang: Lang = 'en'): string {
  return (lang === 'vi' ? ROLE_LABELS_VI[role] : undefined) ?? ROLE_LABELS[role] ?? role;
}

export function stateLabel(state: AgentState | '', lang: Lang = 'en'): string {
  if (!state) return '—';
  return (lang === 'vi' ? STATE_LABELS_VI[state] : STATE_LABELS[state]) ?? state;
}
