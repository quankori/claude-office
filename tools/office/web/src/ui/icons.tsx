// Small stroke icons (24×24, currentColor), drawn inline so the UI needs no icon font or image files.
import type { ActivityKind } from './format';

const PATHS = {
  home: 'M3 11l9-7 9 7M5 10v10h5v-6h4v6h5V10',
  focus: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 8a4 4 0 100 8 4 4 0 000-8z',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  expand: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 10a3.5 3.5 0 100 7 3.5 3.5 0 000-7z',
  tag: 'M3 12V4h8l10 10-8 8zM7.5 7.5h.01',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 019.5 4 8 8 0 1020 14.5z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM21 21l-5-5',
  read: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h5',
  edit: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  command: 'M4 6l6 6-6 6M12 18h8',
  web: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  jira: 'M7 4h10v16H7zM10 8h4M10 12h4M10 16h2',
  db: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3-3.1 3-7 3-7-1.3-7-3zM5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3',
  delegate: 'M9 11a3 3 0 100-6 3 3 0 000 6zM3 20c0-3.3 2.7-5 6-5s6 1.7 6 5M17 8h4M19 6v4',
  attention: 'M12 3l10 18H2zM12 10v5M12 18h.01',
  prompt: 'M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z',
  lifecycle: 'M12 4a8 8 0 100 16 8 8 0 000-16zM12 8v4l3 2',
  bell: 'M6 16V11a6 6 0 0112 0v5l2 2H4zM10 20a2 2 0 004 0',
  close: 'M6 6l12 12M18 6L6 18',
  list: 'M4 6h16M4 12h16M4 18h10',
  stop: 'M7 7h10v10H7z',
} as const;

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.9}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

export function kindIcon(kind: ActivityKind): IconName {
  return kind;
}

/** A cartoon cow head used as the logo and as session avatars. */
export function CowFace({ size = 36, spot = '#2b2724' }: { size?: number; spot?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <path d="M6 13l-4-2 3 6zM34 13l4-2-3 6z" fill="#f0a8a2" />
      <path d="M12 7l-2-5 5 4zM28 7l2-5-5 4z" fill="#efe3c2" />
      <rect x="8" y="6" width="24" height="26" rx="9" fill="#f3efe6" />
      <path d="M8 15c0-5 3-9 9-9-1 5-5 8-9 9z" fill={spot} />
      <circle cx="15" cy="17" r="2.2" fill="#1d1a19" />
      <circle cx="25" cy="17" r="2.2" fill="#1d1a19" />
      <circle cx="15.7" cy="16.3" r="0.7" fill="#fff" />
      <circle cx="25.7" cy="16.3" r="0.7" fill="#fff" />
      <rect x="10" y="22" width="20" height="12" rx="6" fill="#f0a8a2" />
      <ellipse cx="16" cy="28" rx="1.6" ry="2" fill="#a85a5a" />
      <ellipse cx="24" cy="28" rx="1.6" ry="2" fill="#a85a5a" />
    </svg>
  );
}
