// UI text in English and Vietnamese. Keys are the English text's role, values may contain {placeholders}.
import { useCallback } from 'react';
import { useView, type Lang } from './farm/view';

const EN = {
  // top bar
  demo: 'DEMO · replayed data',
  cowsNeedYou: '{n} cows need you',
  cowNeedsYou: '1 cow needs you',
  connLive: 'Live',
  connSyncing: 'Syncing…',
  connOffline: 'Offline, retrying…',
  alerts: 'Alerts',
  alertsOn: 'Alerts on',
  alertsOnHint: 'Alerts are on: sound + notification when a cow needs you',
  alertsOffHint: 'Turn on sound + notifications when a cow needs you',
  alertsBlocked: 'The browser is blocking notifications',
  alertsFailed: 'Could not enable sound/notifications',
  language: 'Language',
  // sessions panel
  barns: 'Barns',
  receiving: 'receiving data',
  syncing: 'syncing…',
  offline: 'offline',
  sessionsLine: '{n} sessions · {m} helper cows at work',
  working: 'working',
  needsYou: 'needs you',
  resting: 'resting',
  searchPlaceholder: 'Search project, ticket, folder…',
  noSessions: 'No sessions yet. Start Claude Code in the workspace.',
  open: 'Open',
  ended: 'Ended',
  starting: 'Starting…',
  hiddenBarn: 'not shown on the farm (one barn mode)',
  // activity panel
  activity: 'Activity',
  live: 'live',
  paused: 'paused',
  barnsOpen: 'Barns open',
  reads: 'Reads',
  edits: 'Edits',
  commands: 'Commands',
  askedYou: 'Asked you',
  countsNote: 'Counts cover the latest 500 events.',
  wholeFarm: 'Whole farm',
  thisBarn: 'This barn',
  all: 'All',
  web: 'Web & MCP',
  loading: 'Loading…',
  historyError: 'Could not load the history (is the backend running?).',
  nothing: 'Nothing here yet.',
  loadMore: 'Load more',
  close: 'Close',
  // approvals
  waitingForYou: 'Waiting for you',
  wantsTo: '{who} wants to: {what}',
  allow: 'Allow',
  deny: 'Deny',
  secondsLeft: '{s}s left',
  terminalFallback: 'No answer in time: Claude asks in the terminal instead.',
  filterNeedsYou: 'Needs you',
  planWaits: 'Plan {key} is waiting for approval',
  readPlan: 'Read the plan',
  approve: 'Approve',
  approved: 'Approved. Type /implement {key} in Claude to start.',
  approveNotes: 'To approve with notes, type /approve {key} <notes> in Claude.',
  approveThisPlan: 'Approve this plan',
  failed: 'Failed: {msg}',
  // toolbar
  toolWholeFarm: 'Whole farm',
  toolFocus: 'Go to the selected barn',
  toolLabels: 'Show labels',
  toolZoomOut: 'Zoom out',
  toolZoomIn: 'Zoom in',
  toolFullscreen: 'Full screen',
  toolScreenshot: 'Save a screenshot',
  toolOneBarn: 'One barn',
  toolAllBarns: 'All barns',
  toolOneBarnHint: 'Show only the barn you are working in, or every session',
  day: 'Day',
  night: 'Night',
  // scene
  emptyTitle: 'The barn is empty.',
  emptyText: 'Start Claude Code in the workspace folder, or run {cmd} for a demo.',
  waitingForClaude: 'waiting for Claude Code',
  areaJira: 'Jira board',
  areaTanks: 'Milk tanks · DB',
  areaHay: 'Hay bar',
  areaPicnic: 'Picnic table',
  areaLead: 'Lead',
  awaitingApproval: 'Awaiting approval · {keys}',
  cowsCount: '{n} cows',
  cowCount: '1 cow',
  chipNeedsYou: '! Needs you',
  statusWAITING_APPROVAL: 'awaiting approval',
  statusAPPROVED: 'approved',
  statusDONE: 'shipped',
  statusDROPPED: 'dropped',
};

export type TextKey = keyof typeof EN;

const VI: Record<TextKey, string> = {
  demo: 'DEMO · dữ liệu phát lại',
  cowsNeedYou: '{n} con bò cần bạn',
  cowNeedsYou: '1 con bò cần bạn',
  connLive: 'Trực tiếp',
  connSyncing: 'Đang đồng bộ…',
  connOffline: 'Mất kết nối, đang thử lại…',
  alerts: 'Thông báo',
  alertsOn: 'Đang bật thông báo',
  alertsOnHint: 'Đang bật: có tiếng chuông và thông báo khi một con bò cần bạn',
  alertsOffHint: 'Bật tiếng chuông và thông báo khi một con bò cần bạn',
  alertsBlocked: 'Trình duyệt đang chặn thông báo',
  alertsFailed: 'Không bật được âm thanh/thông báo',
  language: 'Ngôn ngữ',
  barns: 'Chuồng bò',
  receiving: 'đang nhận dữ liệu',
  syncing: 'đang đồng bộ…',
  offline: 'mất kết nối',
  sessionsLine: '{n} phiên · {m} bò trợ lý đang làm',
  working: 'đang làm',
  needsYou: 'cần bạn',
  resting: 'đang nghỉ',
  searchPlaceholder: 'Tìm dự án, ticket, thư mục…',
  noSessions: 'Chưa có phiên nào. Mở Claude Code trong workspace.',
  open: 'Đang mở',
  ended: 'Đã kết thúc',
  starting: 'Đang khởi động…',
  hiddenBarn: 'không hiện trên trại (chế độ một chuồng)',
  activity: 'Hoạt động',
  live: 'trực tiếp',
  paused: 'tạm dừng',
  barnsOpen: 'Chuồng mở',
  reads: 'Đọc',
  edits: 'Sửa',
  commands: 'Lệnh',
  askedYou: 'Hỏi bạn',
  countsNote: 'Đếm trên 500 sự kiện gần nhất.',
  wholeFarm: 'Cả trại',
  thisBarn: 'Chuồng này',
  all: 'Tất cả',
  web: 'Web & MCP',
  loading: 'Đang tải…',
  historyError: 'Không tải được lịch sử (backend có đang chạy không?).',
  nothing: 'Chưa có gì.',
  loadMore: 'Xem thêm',
  close: 'Đóng',
  waitingForYou: 'Chờ bạn duyệt',
  wantsTo: '{who} muốn: {what}',
  allow: 'Cho phép',
  deny: 'Từ chối',
  secondsLeft: 'còn {s}s',
  terminalFallback: 'Hết giờ mà chưa trả lời thì Claude hỏi lại trong terminal.',
  filterNeedsYou: 'Cần bạn',
  planWaits: 'Plan {key} đang chờ duyệt',
  readPlan: 'Xem plan',
  approve: 'Duyệt',
  approved: 'Đã duyệt. Gõ /implement {key} trong Claude để bắt đầu.',
  approveNotes: 'Muốn duyệt kèm ghi chú thì gõ /approve {key} <ghi chú> trong Claude.',
  approveThisPlan: 'Duyệt plan này',
  failed: 'Lỗi: {msg}',
  toolWholeFarm: 'Cả trại',
  toolFocus: 'Tới chuồng đang chọn',
  toolLabels: 'Hiện nhãn',
  toolZoomOut: 'Thu nhỏ',
  toolZoomIn: 'Phóng to',
  toolFullscreen: 'Toàn màn hình',
  toolScreenshot: 'Chụp ảnh',
  toolOneBarn: 'Một chuồng',
  toolAllBarns: 'Mọi chuồng',
  toolOneBarnHint: 'Chỉ hiện chuồng đang làm, hoặc mọi phiên',
  day: 'Ngày',
  night: 'Đêm',
  emptyTitle: 'Chuồng đang trống.',
  emptyText: 'Mở Claude Code trong thư mục workspace, hoặc chạy {cmd} để xem demo.',
  waitingForClaude: 'đang chờ Claude Code',
  areaJira: 'Bảng Jira',
  areaTanks: 'Bồn sữa · DB',
  areaHay: 'Máng cỏ',
  areaPicnic: 'Bàn picnic',
  areaLead: 'Bò đầu đàn',
  awaitingApproval: 'Chờ duyệt · {keys}',
  cowsCount: '{n} con bò',
  cowCount: '1 con bò',
  chipNeedsYou: '! Cần bạn',
  statusWAITING_APPROVAL: 'chờ duyệt',
  statusAPPROVED: 'đã duyệt',
  statusDONE: 'đã ship',
  statusDROPPED: 'đã bỏ',
};

export type Vars = Record<string, string | number>;

export function translate(lang: Lang, key: TextKey, vars?: Vars): string {
  let s: string = (lang === 'vi' ? VI[key] : EN[key]) ?? EN[key] ?? key;
  if (vars) for (const [k, v] of Object.entries(vars)) s = s.split(`{${k}}`).join(String(v));
  return s;
}

export type T = (key: TextKey, vars?: Vars) => string;

/** The translate function for the current language; components re-render when it changes. */
export function useT(): T {
  const lang = useView((s) => s.lang);
  return useCallback((key: TextKey, vars?: Vars) => translate(lang, key, vars), [lang]);
}

export function useLang(): Lang {
  return useView((s) => s.lang);
}

/** Status of a ticket's plan, translated; unknown statuses are shown as is. */
export function planStatusText(t: T, status: string): string {
  const key = `status${status}` as TextKey;
  return key in EN ? t(key) : status.toLowerCase();
}
