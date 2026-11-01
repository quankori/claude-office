import { create } from 'zustand';

/** The DOM layer every in-scene label renders into; it exists before the 3D scene mounts. */
export const overlayRef: { current: HTMLElement } = { current: null as unknown as HTMLElement };

export type CameraRequest =
  | { kind: 'fit' }
  | { kind: 'focus'; sessionId: string };

export type Lang = 'vi' | 'en';

function stored<T extends string>(key: string, fallback: T, allowed: readonly T[]): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : fallback;
  } catch {
    return fallback;
  }
}

function store(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode: keep it for this page only
  }
}

interface ViewState {
  lang: Lang;
  allBarns: boolean; // false = only the barn of the selected session (the open ticket by default)
  night: boolean;
  labels: boolean;
  zoomPct: number;
  request: (CameraRequest & { seq: number }) | null;
  capture: (() => string) | null;
  zoomBy: ((factor: number) => void) | null;

  setLang: (lang: Lang) => void;
  setAllBarns: (all: boolean) => void;
  setNight: (night: boolean) => void;
  toggleLabels: () => void;
  setZoomPct: (pct: number) => void;
  ask: (req: CameraRequest) => void;
  setCapture: (fn: (() => string) | null) => void;
  setZoomBy: (fn: ((factor: number) => void) | null) => void;
}

const hour = new Date().getHours();
let seq = 0;

export const useView = create<ViewState>()((set) => ({
  lang: stored<Lang>('ai-office-lang', 'vi', ['vi', 'en']),
  allBarns: stored('ai-office-barns', 'one', ['one', 'all']) === 'all',
  night: hour < 6 || hour >= 18,
  labels: true,
  zoomPct: 100,
  request: null,
  capture: null,
  zoomBy: null,

  setLang: (lang) => {
    store('ai-office-lang', lang);
    set({ lang });
  },
  setAllBarns: (allBarns) => {
    store('ai-office-barns', allBarns ? 'all' : 'one');
    set({ allBarns });
  },
  setNight: (night) => set({ night }),
  toggleLabels: () => set((s) => ({ labels: !s.labels })),
  setZoomPct: (zoomPct) => set({ zoomPct }),
  ask: (req) => set({ request: { ...req, seq: ++seq } }),
  setCapture: (capture) => set({ capture }),
  setZoomBy: (zoomBy) => set({ zoomBy }),
}));

/** Saves the current 3D view as a PNG. */
export function downloadScreenshot(): void {
  const url = useView.getState().capture?.();
  if (!url) return;
  const a = document.createElement('a');
  a.href = url;
  a.download = `ai-office-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.png`;
  a.click();
}
