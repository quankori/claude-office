import { useEffect } from 'react';
import { detectBanners, sortBanners, useBanners, type Banner } from '../alerts';
import { useView } from '../farm/view';
import { alarm, alertPermission, ding, fanfare, notify } from '../notify';
import { bannerTitleIn } from '../ui/Banner';
import { useOfficeStore } from './office';

const TITLE = document.title || 'AI Office';
const MARK: Partial<Record<Banner['kind'], string>> = { fire: '🔥', done: '✅', ready: '📋', warn: '⚠️' };

/**
 * Watches the store for things worth a banner (shipped, on fire, plan ready, run ended) and for new permission
 * prompts; plays a sound and shows a browser notification when alerts are on, and marks the tab title.
 */
export function useAlerts(): void {
  useEffect(
    () =>
      useOfficeStore.subscribe((next, prev) => {
        if (prev.bootId === null || next.bootId === null) return; // the first snapshot is not news
        if (next.runs === prev.runs && next.plans === prev.plans && next.sessions === prev.sessions && next.permissions === prev.permissions) {
          return;
        }
        // A new run of a ticket replaces its old warnings (the barn fire goes out too, see fireReason).
        const known = new Set(prev.runs.map((r) => r.id));
        for (const r of next.runs) if (!known.has(r.id)) useBanners.getState().settle(r.ticketKey);
        const fresh = useBanners.getState().push(detectBanners(prev, next));
        // A barn that caught fire or shipped comes into view, even in one barn mode.
        const loud = sortBanners(fresh).find((b) => (b.kind === 'fire' || b.kind === 'done') && b.sessionId && next.sessions[b.sessionId]);
        if (loud?.sessionId) {
          next.selectSession(loud.sessionId);
          useView.getState().ask({ kind: 'focus', sessionId: loud.sessionId });
        }
        if (!next.alertsOn) return;
        const kinds = new Set(fresh.map((b) => b.kind));
        if (kinds.has('fire')) alarm();
        else if (kinds.has('done')) fanfare();
        else if (kinds.has('ready') || kinds.has('warn')) ding();
        const lang = useView.getState().lang;
        for (const b of fresh) if (b.kind !== 'info') notify('AI Office', bannerTitleIn(lang, b), b.id);

        const asked = new Set(prev.permissions.map((p) => p.id));
        for (const p of next.permissions) {
          if (!asked.has(p.id)) alertPermission(p, p.ticketKey ?? next.sessions[p.sessionId]?.ticketKey ?? p.project);
        }
      }),
    [],
  );

  // The tab title shows the most urgent banner, so a background tab still says "done" or "fire".
  useEffect(
    () =>
      useBanners.subscribe((st) => {
        const top = sortBanners(st.list)[0];
        const mark = top ? MARK[top.kind] : undefined;
        document.title = mark ? `${mark} ${top.key ?? ''} · ${TITLE}` : TITLE;
      }),
    [],
  );
}
